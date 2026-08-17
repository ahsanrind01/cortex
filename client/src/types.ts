export type IngestionSourceType = 'file' | 'url' | 'github';

export interface Project {
  id: string;
  user_id?: string | null;
  name: string;
  source_type: IngestionSourceType | string;
  source_info: string;
  chunk_count: number;
  created_at: string;
  updated_at: string;
}

export interface ProjectSource {
  id: string;
  project_id: string;
  source_type: IngestionSourceType;
  source_info: string;
  content_hash?: string | null;
  chunk_count: number;
  status: 'completed' | 'syncing' | 'failed';
  auto_sync: boolean;
  last_synced_at: string;
  created_at: string;
}

export interface SourceCitation {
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

export interface ChatMessage {
  id: string;
  sender: 'user' | 'assistant';
  text: string;
  timestamp: string;
  sources?: SourceCitation[];
  confidence?: ConfidenceSignal;
  isLoading?: boolean;
  isError?: boolean;
}

export interface Conversation {
  id: string;
  project_id: string;
  title: string;
  created_at: string;
  updated_at: string;
}

export interface ServerMessage {
  id: string;
  conversation_id: string;
  project_id: string;
  role: 'user' | 'assistant';
  content: string;
  sources: SourceCitation[];
  confidence: ConfidenceLevel | null;
  created_at: string;
}

export interface IngestionFormState {
  name: string;
  sourceType: IngestionSourceType;
  sourceUrl: string;
  file: File | null;
  autoSync?: boolean;
}

export interface UserProfile {
  id: string;
  email: string;
  name: string | null;
  apiKey: string;
  createdAt: string;
}
