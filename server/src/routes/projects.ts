import { Router, Request, Response, NextFunction } from 'express';
import multer from 'multer';
import { vectorStore } from '../rag/vector-store.js';
import { ingestionPipeline } from '../ingestion/pipeline.js';
import { FileAdapter } from '../ingestion/file-adapter.js';
import { UrlAdapter } from '../ingestion/url-adapter.js';
import { GitHubAdapter } from '../ingestion/github-adapter.js';
import { IngestionSource, IngestionSourceType } from '../ingestion/types.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024 }, // 25 MB max
});

export const projectsRouter = Router();

// GET /api/projects - list all projects (scoped to authenticated user)
projectsRouter.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = req.user?.id;
    const projects = await vectorStore.getProjects(userId);
    res.json({ projects });
  } catch (err) {
    next(err);
  }
});

// GET /api/projects/:id - get single project
projectsRouter.get('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = req.user?.id;
    const project = await vectorStore.getProjectById(req.params.id, userId);
    if (!project) {
      res.status(404).json({ error: `Project '${req.params.id}' not found` });
      return;
    }
    res.json({ project });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/projects/:id - delete project
projectsRouter.delete('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = req.user?.id;
    const deleted = await vectorStore.deleteProject(req.params.id, userId);
    if (!deleted) {
      res.status(404).json({ error: `Project '${req.params.id}' not found` });
      return;
    }
    res.json({ success: true, message: 'Project deleted successfully' });
  } catch (err) {
    next(err);
  }
});

// Helper to create appropriate adapter from request
function createAdapterFromRequest(req: Request): { adapter: IngestionSource; sourceType: IngestionSourceType; sourceInfo: string; autoSync: boolean } {
  const sourceType = (req.body.sourceType || '').trim() as IngestionSourceType;
  const sourceUrl = (req.body.sourceUrl || '').trim();
  const autoSync = req.body.autoSync === 'true' || req.body.autoSync === true;

  if (!['file', 'url', 'github'].includes(sourceType)) {
    throw new Error("Invalid sourceType. Must be one of: 'file', 'url', 'github'.");
  }

  let adapter: IngestionSource;
  let sourceInfo = '';

  if (sourceType === 'file') {
    if (!req.file) {
      throw new Error('A file must be uploaded when sourceType is "file".');
    }
    adapter = new FileAdapter({
      buffer: req.file.buffer,
      originalname: req.file.originalname,
      mimetype: req.file.mimetype,
    });
    sourceInfo = req.file.originalname;
  } else if (sourceType === 'url') {
    if (!sourceUrl) {
      throw new Error('sourceUrl is required when sourceType is "url".');
    }
    adapter = new UrlAdapter(sourceUrl);
    sourceInfo = sourceUrl;
  } else if (sourceType === 'github') {
    if (!sourceUrl) {
      throw new Error('sourceUrl is required when sourceType is "github".');
    }
    adapter = new GitHubAdapter(sourceUrl);
    sourceInfo = sourceUrl;
  } else {
    throw new Error('Unsupported ingestion source.');
  }

  return { adapter, sourceType, sourceInfo, autoSync };
}

// POST /api/projects - Ingest knowledge source and create a new project
projectsRouter.post('/', upload.single('file'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const name = (req.body.name || '').trim();
    if (!name) {
      res.status(400).json({ error: 'Project name is required.' });
      return;
    }

    const { adapter, sourceType, sourceInfo, autoSync } = createAdapterFromRequest(req);
    const userId = req.user?.id;

    const result = await ingestionPipeline.run(adapter, name, sourceType, sourceInfo, userId, autoSync);
    res.status(201).json(result);
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Project creation failed' });
  }
});

// GET /api/projects/:id/sources - list all ingested sources for an existing project
projectsRouter.get('/:id/sources', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const project = await vectorStore.getProjectById(req.params.id, req.user?.id);
    if (!project) {
      res.status(404).json({ error: 'Project not found' });
      return;
    }

    const sources = await vectorStore.getIngestions(req.params.id);
    res.json({ sources });
  } catch (err) {
    next(err);
  }
});

// POST /api/projects/:id/sources - add a new source to an existing project
projectsRouter.post('/:id/sources', upload.single('file'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const project = await vectorStore.getProjectById(req.params.id, req.user?.id);
    if (!project) {
      res.status(404).json({ error: 'Project not found' });
      return;
    }

    const { adapter, sourceType, sourceInfo, autoSync } = createAdapterFromRequest(req);
    const ingestion = await ingestionPipeline.addSourceToProject(
      req.params.id,
      adapter,
      sourceType,
      sourceInfo,
      autoSync
    );

    res.status(201).json({ ingestion });
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Failed to add source to project' });
  }
});

// DELETE /api/projects/:id/sources/:sourceId - delete a single source and its chunks
projectsRouter.delete('/:id/sources/:sourceId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const project = await vectorStore.getProjectById(req.params.id, req.user?.id);
    if (!project) {
      res.status(404).json({ error: 'Project not found' });
      return;
    }

    const deleted = await vectorStore.deleteIngestion(req.params.sourceId, req.params.id);
    if (!deleted) {
      res.status(404).json({ error: 'Source not found' });
      return;
    }

    res.json({ success: true, message: 'Source and associated chunks deleted successfully' });
  } catch (err) {
    next(err);
  }
});

// POST /api/projects/:id/sources/:sourceId/sync - trigger differential re-sync
projectsRouter.post('/:id/sources/:sourceId/sync', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const project = await vectorStore.getProjectById(req.params.id, req.user?.id);
    if (!project) {
      res.status(404).json({ error: 'Project not found' });
      return;
    }

    const syncResult = await ingestionPipeline.syncSource(req.params.id, req.params.sourceId);
    res.json({ success: true, ...syncResult });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Sync failed' });
  }
});
