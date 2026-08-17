import { generateText, streamText, tool } from 'ai';
import { createGroq } from '@ai-sdk/groq';
import { z } from 'zod';
import { CONFIG } from '../config.js';
import { embedder } from '../rag/embedder.js';
import { vectorStore, ScoredChunk } from '../rag/vector-store.js';

export interface ChatSourceCitation {
  sourceName: string;
  snippet: string;
  similarity?: number;
  chunkIndex?: number;
  startLine?: number;
  endLine?: number;
  githubUrl?: string;
  sectionHeading?: string;
}

export type ConfidenceLevel = 'high' | 'medium' | 'low';

export interface ConfidenceSignal {
  level: ConfidenceLevel;
  avgSimilarity: number;
  topSimilarity: number;
}

export interface ToolCallEvent {
  toolName: string;
  query: string;
  chunksFound: number;
}

export interface ChatResponse {
  answer: string;
  sources: ChatSourceCitation[];
  confidence: ConfidenceSignal;
  toolCalls?: ToolCallEvent[];
}

export interface StreamChatResult {
  textStream: AsyncIterable<string>;
  sources: ChatSourceCitation[];
  confidence: ConfidenceSignal;
  onToolCall?: (event: ToolCallEvent) => void;
}

export interface ConversationMessage {
  role: 'user' | 'assistant';
  content: string;
}

export class ChatService {
  private groqClient: ReturnType<typeof createGroq>;

  constructor() {
    this.groqClient = createGroq({
      apiKey: CONFIG.GROQ_API_KEY,
    });
  }

  /**
   * Computes a confidence signal from retrieved chunks based on similarity scores.
   */
  private computeConfidence(retrievedChunks: ScoredChunk[]): ConfidenceSignal {
    if (retrievedChunks.length === 0) {
      return { level: 'low', avgSimilarity: 0, topSimilarity: 0 };
    }

    const topSimilarity = retrievedChunks[0].similarity;
    const avgSimilarity =
      retrievedChunks.reduce((sum, c) => sum + c.similarity, 0) / retrievedChunks.length;

    let level: ConfidenceLevel;
    if (topSimilarity >= CONFIG.CONFIDENCE_HIGH_THRESHOLD) {
      level = 'high';
    } else if (topSimilarity >= CONFIG.CONFIDENCE_MEDIUM_THRESHOLD) {
      level = 'medium';
    } else {
      level = 'low';
    }

    return {
      level,
      avgSimilarity: Math.round(avgSimilarity * 1000) / 1000,
      topSimilarity: Math.round(topSimilarity * 1000) / 1000,
    };
  }

  /**
   * Condenses multi-turn conversation history + new question into a
   * standalone search query using a fast Groq model.
   */
  async condenseQuery(
    history: ConversationMessage[],
    newQuestion: string
  ): Promise<string> {
    if (history.length === 0) {
      return newQuestion;
    }

    const historyBlock = history
      .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content}`)
      .join('\n');

    try {
      const result = await generateText({
        model: this.groqClient(CONFIG.CONDENSE_MODEL),
        system: `You are a query rewriter. Given a conversation history and a follow-up question, rewrite the follow-up question into a standalone search query that captures all necessary context. Output ONLY the rewritten query — no explanation, no preamble.`,
        prompt: `CONVERSATION HISTORY:\n${historyBlock}\n\nFOLLOW-UP QUESTION:\n${newQuestion}\n\nSTANDALONE SEARCH QUERY:`,
        temperature: 0,
        maxTokens: 200,
      });
      const condensed = result.text.trim();
      return condensed || newQuestion;
    } catch (err: any) {
      console.warn('⚠️ Query condensation failed, using raw question:', err.message);
      return newQuestion;
    }
  }

  private buildSystemPrompt(): string {
    return `You are Cortex, an intelligent, strictly grounded RAG knowledge assistant.

CRITICAL OPERATIONAL RULES:
1. Answer the user's question EXCLUSIVELY and STRICTLY using the provided context chunks below and any additional context obtained via tools.
2. If the initial context chunks DO NOT contain sufficient factual information to answer the question, use the 'refineSearch' tool to search for specific terms or missing information.
3. If after searching the knowledge base there is still insufficient factual evidence, you MUST state clearly and directly that you do not have enough information in the provided knowledge base to answer the question.
4. NEVER make assumptions, extrapolate unsupported facts, or use outside/general world knowledge that is not directly supported by the context chunks.
5. When stating facts, maintain precise fidelity to the source text. Mention relevant source documents or filenames if helpful.
6. Format your response cleanly using markdown (paragraphs, lists, code blocks where appropriate).`;
  }

  private formatSources(retrievedChunks: ScoredChunk[]): ChatSourceCitation[] {
    return retrievedChunks.map((chunk) => {
      const snippet =
        chunk.text.length > 240
          ? chunk.text.slice(0, 240).trim() + '...'
          : chunk.text.trim();

      const meta = chunk.metadata || {};

      return {
        sourceName: chunk.sourceName,
        snippet,
        similarity: Math.round(chunk.similarity * 1000) / 1000,
        chunkIndex: chunk.chunkIndex,
        startLine: meta.startLine,
        endLine: meta.endLine,
        githubUrl: meta.githubUrl,
        sectionHeading: meta.sectionHeading,
      };
    });
  }

  /**
   * Retrieves relevant chunks using hybrid search (if enabled) or vector-only.
   * Strictly scoped to projectId.
   */
  private async retrieveChunks(
    projectId: string,
    searchQuery: string
  ): Promise<ScoredChunk[]> {
    const questionEmbedding = await embedder.embed(searchQuery);

    if (CONFIG.HYBRID_SEARCH_ENABLED) {
      return vectorStore.hybridSearch(
        projectId,
        questionEmbedding,
        searchQuery,
        CONFIG.TOP_K_DEFAULT
      );
    }

    return vectorStore.searchSimilarChunks(
      projectId,
      questionEmbedding,
      CONFIG.TOP_K_DEFAULT
    );
  }

  /**
   * Generates a complete grounded response (non-streaming).
   * Supports multi-turn memory, hybrid retrieval, confidence signals, and agentic refinement tools.
   */
  async chat(
    projectId: string,
    question: string,
    conversationHistory: ConversationMessage[] = [],
    userId?: string | null
  ): Promise<ChatResponse> {
    const cleanQuestion = question.trim();
    if (!cleanQuestion) {
      throw new Error('Question cannot be empty.');
    }

    const project = await vectorStore.getProjectById(projectId, userId);
    if (!project) {
      throw new Error(`Project with ID '${projectId}' was not found.`);
    }

    if (project.chunk_count === 0) {
      return {
        answer:
          'This knowledge base contains no ingested documents yet. Please ingest content to begin querying.',
        sources: [],
        confidence: { level: 'low', avgSimilarity: 0, topSimilarity: 0 },
      };
    }

    const searchQuery = await this.condenseQuery(conversationHistory, cleanQuestion);
    const allRetrievedChunks = await this.retrieveChunks(projectId, searchQuery);
    const seenChunkIds = new Set(allRetrievedChunks.map((c) => c.id));
    const toolCallEvents: ToolCallEvent[] = [];

    // Define agentic retrieval refinement tool
    const refineSearchTool = tool({
      description:
        'Search the knowledge base again with an alternative, more specific, or refined search query if the initial context was insufficient to answer the question.',
      parameters: z.object({
        query: z.string().describe('The specific search query to look up in the knowledge base'),
      }),
      execute: async ({ query: refinedQuery }) => {
        const moreChunks = await this.retrieveChunks(projectId, refinedQuery);
        let newlyAdded = 0;
        for (const chunk of moreChunks) {
          if (!seenChunkIds.has(chunk.id)) {
            seenChunkIds.add(chunk.id);
            allRetrievedChunks.push(chunk);
            newlyAdded++;
          }
        }
        toolCallEvents.push({
          toolName: 'refineSearch',
          query: refinedQuery,
          chunksFound: newlyAdded,
        });

        if (moreChunks.length === 0) {
          return 'No additional matching documents found for this query.';
        }

        return moreChunks
          .map((c, idx) => `[Additional Source ${idx + 1}: ${c.sourceName}]\n${c.text}`)
          .join('\n\n---\n\n');
      },
    });

    const contextBlock = allRetrievedChunks
      .map(
        (chunk, i) =>
          `[Source Document ${i + 1}: ${chunk.sourceName}]\n${chunk.text}`
      )
      .join('\n\n---\n\n');

    const userPrompt = `CONTEXT DOCUMENTS:
${contextBlock}

USER QUESTION:
${cleanQuestion}

Please provide a grounded answer based strictly on the above context:`;

    try {
      const response = await generateText({
        model: this.groqClient(CONFIG.GROQ_CHAT_MODEL),
        system: this.buildSystemPrompt(),
        prompt: userPrompt,
        temperature: 0.1,
        maxSteps: 3, // Initial pass + up to 2 tool refinement rounds
        tools: {
          refineSearch: refineSearchTool,
        },
      });

      const confidence = this.computeConfidence(allRetrievedChunks);

      return {
        answer: response.text,
        sources: this.formatSources(allRetrievedChunks),
        confidence,
        toolCalls: toolCallEvents.length > 0 ? toolCallEvents : undefined,
      };
    } catch (err: any) {
      console.error('Groq LLM generation error:', err);
      throw new Error(`LLM Generation error: ${err.message || err}`);
    }
  }

  /**
   * Streams a grounded response token-by-token using Vercel AI SDK streamText.
   */
  async streamChat(
    projectId: string,
    question: string,
    conversationHistory: ConversationMessage[] = [],
    userId?: string | null
  ): Promise<StreamChatResult> {
    const cleanQuestion = question.trim();
    if (!cleanQuestion) {
      throw new Error('Question cannot be empty.');
    }

    const project = await vectorStore.getProjectById(projectId, userId);
    if (!project) {
      throw new Error(`Project with ID '${projectId}' was not found.`);
    }

    const emptyConfidence: ConfidenceSignal = { level: 'low', avgSimilarity: 0, topSimilarity: 0 };

    if (project.chunk_count === 0) {
      async function* emptyGen() {
        yield 'This knowledge base contains no ingested documents yet. Please ingest content to begin querying.';
      }
      return {
        textStream: emptyGen(),
        sources: [],
        confidence: emptyConfidence,
      };
    }

    const searchQuery = await this.condenseQuery(conversationHistory, cleanQuestion);
    const allRetrievedChunks = await this.retrieveChunks(projectId, searchQuery);
    const seenChunkIds = new Set(allRetrievedChunks.map((c) => c.id));
    const confidence = this.computeConfidence(allRetrievedChunks);

    const refineSearchTool = tool({
      description:
        'Search the knowledge base again with an alternative, more specific, or refined search query if initial context was insufficient.',
      parameters: z.object({
        query: z.string().describe('The specific search query to look up in the knowledge base'),
      }),
      execute: async ({ query: refinedQuery }) => {
        const moreChunks = await this.retrieveChunks(projectId, refinedQuery);
        for (const chunk of moreChunks) {
          if (!seenChunkIds.has(chunk.id)) {
            seenChunkIds.add(chunk.id);
            allRetrievedChunks.push(chunk);
          }
        }
        return moreChunks
          .map((c, idx) => `[Additional Source ${idx + 1}: ${c.sourceName}]\n${c.text}`)
          .join('\n\n---\n\n');
      },
    });

    const contextBlock = allRetrievedChunks
      .map(
        (chunk, i) =>
          `[Source Document ${i + 1}: ${chunk.sourceName}]\n${chunk.text}`
      )
      .join('\n\n---\n\n');

    const userPrompt = `CONTEXT DOCUMENTS:
${contextBlock}

USER QUESTION:
${cleanQuestion}

Please provide a grounded answer based strictly on the above context:`;

    try {
      const result = streamText({
        model: this.groqClient(CONFIG.GROQ_CHAT_MODEL),
        system: this.buildSystemPrompt(),
        prompt: userPrompt,
        temperature: 0.1,
        maxSteps: 3,
        tools: {
          refineSearch: refineSearchTool,
        },
      });

      return {
        textStream: result.textStream,
        sources: this.formatSources(allRetrievedChunks),
        confidence,
      };
    } catch (err: any) {
      console.error('Groq LLM stream generation error:', err);
      throw new Error(`LLM Generation error: ${err.message || err}`);
    }
  }
}

export const chatService = new ChatService();
