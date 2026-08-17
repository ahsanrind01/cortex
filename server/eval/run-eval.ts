import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { initDb } from '../src/db/init.js';
import { vectorStore } from '../src/rag/vector-store.js';
import { ingestionPipeline } from '../src/ingestion/pipeline.js';
import { FileAdapter } from '../src/ingestion/file-adapter.js';
import { chatService } from '../src/services/chat-service.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface EvalItem {
  id: string;
  project: string;
  source_file: string;
  question: string;
  expected_source: string;
  expected_keywords: string[];
}

interface EvalResult {
  id: string;
  question: string;
  sourceRecall: boolean;
  topSource: string;
  keywordScore: number; // 0.0 - 1.0
  missingKeywords: string[];
  confidence: string;
  latencyMs: number;
  answerSnippet: string;
}

async function loadOrIngestDemoProject(
  projectName: string,
  fileName: string,
  filePath: string
): Promise<string> {
  const projects = await vectorStore.getProjects();
  const existing = projects.find((p) => p.name === projectName);
  if (existing && existing.chunk_count > 0) {
    return existing.id;
  }

  console.log(`📦 Ingesting eval dataset for '${projectName}' from ${filePath}...`);
  const fileBuffer = fs.readFileSync(filePath);
  const adapter = new FileAdapter({
    buffer: fileBuffer,
    originalname: fileName,
    mimetype: fileName.endsWith('.md') ? 'text/markdown' : 'text/plain',
  });

  const res = await ingestionPipeline.run(adapter, projectName, 'file', fileName);
  return res.projectId;
}

async function runEval() {
  console.log('\n🧠 ========================================================');
  console.log('       CORTEX RAG EVALUATION & BENCHMARK HARNESS           ');
  console.log('========================================================\n');

  await initDb();

  const rootDir = path.resolve(__dirname, '../../');
  const forexPath = path.join(rootDir, 'demo-data/forex-academy/Forex_Academy_Curriculum_and_Policies.txt');
  const nexusPath = path.join(rootDir, 'demo-data/nexus-trade/NexusTrade_Architecture_and_Spec.md');

  // Ingest demo datasets
  const forexProjectId = await loadOrIngestDemoProject(
    'Eval: Forex Academy',
    'Forex_Academy_Curriculum_and_Policies.txt',
    forexPath
  );
  const nexusProjectId = await loadOrIngestDemoProject(
    'Eval: NexusTrade Engine',
    'NexusTrade_Architecture_and_Spec.md',
    nexusPath
  );

  const datasetPath = path.join(__dirname, 'eval-dataset.json');
  const items: EvalItem[] = JSON.parse(fs.readFileSync(datasetPath, 'utf-8'));

  const results: EvalResult[] = [];

  console.log(`🚀 Executing ${items.length} evaluation queries across 2 test suites...\n`);

  for (const item of items) {
    const projectId = item.project.includes('Forex') ? forexProjectId : nexusProjectId;
    const startTime = Date.now();

    try {
      const response = await chatService.chat(projectId, item.question);
      const latencyMs = Date.now() - startTime;

      const sourcesFound = response.sources.map((s) => s.sourceName.toLowerCase());
      const sourceRecall = sourcesFound.some((s) => s.includes(item.expected_source.toLowerCase()));
      const topSource = response.sources[0]?.sourceName || 'None';

      const lowerAnswer = response.answer.toLowerCase();
      const matchedKeywords = item.expected_keywords.filter((kw) =>
        lowerAnswer.includes(kw.toLowerCase())
      );
      const missingKeywords = item.expected_keywords.filter(
        (kw) => !lowerAnswer.includes(kw.toLowerCase())
      );
      const keywordScore =
        item.expected_keywords.length > 0
          ? matchedKeywords.length / item.expected_keywords.length
          : 1.0;

      results.push({
        id: item.id,
        question: item.question,
        sourceRecall,
        topSource,
        keywordScore,
        missingKeywords,
        confidence: response.confidence.level,
        latencyMs,
        answerSnippet: response.answer.slice(0, 100).replace(/\n/g, ' ') + '...',
      });
    } catch (err: any) {
      console.error(`❌ Error evaluating query '${item.id}':`, err.message);
      results.push({
        id: item.id,
        question: item.question,
        sourceRecall: false,
        topSource: 'ERROR',
        keywordScore: 0,
        missingKeywords: item.expected_keywords,
        confidence: 'error',
        latencyMs: Date.now() - startTime,
        answerSnippet: `ERROR: ${err.message}`,
      });
    }
  }

  // Print Formatted CLI Table
  console.log('----------------------------------------------------------------------------------------------------------------------');
  console.log(
    'ID'.padEnd(10) +
    'Recall@5'.padEnd(12) +
    'KW Match'.padEnd(12) +
    'Confidence'.padEnd(14) +
    'Latency'.padEnd(12) +
    'Top Retrieved Source'
  );
  console.log('----------------------------------------------------------------------------------------------------------------------');

  for (const r of results) {
    const recallStr = r.sourceRecall ? '✅ PASS' : '❌ FAIL';
    const kwStr = `${Math.round(r.keywordScore * 100)}%`.padEnd(12);
    const confStr = r.confidence.toUpperCase().padEnd(14);
    const latencyStr = `${r.latencyMs}ms`.padEnd(12);

    console.log(
      r.id.padEnd(10) +
      recallStr.padEnd(12) +
      kwStr +
      confStr +
      latencyStr +
      r.topSource
    );
  }
  console.log('----------------------------------------------------------------------------------------------------------------------\n');

  // Compute Overall Aggregate Metrics
  const totalQueries = results.length;
  const passedRecall = results.filter((r) => r.sourceRecall).length;
  const recallRate = (passedRecall / totalQueries) * 100;
  const avgKeywordScore =
    (results.reduce((acc, r) => acc + r.keywordScore, 0) / totalQueries) * 100;
  const avgLatency = Math.round(
    results.reduce((acc, r) => acc + r.latencyMs, 0) / totalQueries
  );

  console.log('📊 =================== BENCHMARK SUMMARY ===================');
  console.log(`   🎯 Top-K Source Recall:     ${recallRate.toFixed(1)}% (${passedRecall}/${totalQueries})`);
  console.log(`   📝 Keyword Grounding Score: ${avgKeywordScore.toFixed(1)}%`);
  console.log(`   ⚡ Average Query Latency:   ${avgLatency} ms`);
  console.log('============================================================\n');

  if (recallRate < 80) {
    console.error('❌ Eval Failed: Source recall fell below 80% threshold.');
    process.exit(1);
  } else {
    console.log('✅ Evaluation Benchmark Passed Successfully!\n');
    process.exit(0);
  }
}

runEval().catch((err) => {
  console.error('💥 Eval execution error:', err);
  process.exit(1);
});
