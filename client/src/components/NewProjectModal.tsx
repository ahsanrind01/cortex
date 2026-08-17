import React, { useState } from 'react';
import { 
  X, 
  Upload, 
  Globe, 
  GitBranch, 
  FileText, 
  Loader2, 
  AlertCircle, 
  CheckCircle2, 
  FileCheck 
} from 'lucide-react';
import { IngestionSourceType } from '../types.js';
import { createProjectWithFile, createProjectWithUrl } from '../api.js';

interface NewProjectModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (projectId: string) => void;
}

export const NewProjectModal: React.FC<NewProjectModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
}) => {
  const [name, setName] = useState('');
  const [sourceType, setSourceType] = useState<IngestionSourceType>('file');
  const [sourceUrl, setSourceUrl] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);

  const [isLoading, setIsLoading] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const file = e.target.files[0];
      setSelectedFile(file);
      if (!name) {
        // Auto-populate project name from filename without extension
        const baseName = file.name.replace(/\.[^/.]+$/, '');
        setName(baseName.charAt(0).toUpperCase() + baseName.slice(1));
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setErrorMessage('Please enter a project name.');
      return;
    }

    setErrorMessage(null);
    setIsLoading(true);

    try {
      if (sourceType === 'file') {
        if (!selectedFile) {
          throw new Error('Please select a PDF or text file to upload.');
        }
        setStatusMessage(`Extracting, chunking & embedding '${selectedFile.name}'...`);
        const res = await createProjectWithFile(name.trim(), selectedFile);
        setStatusMessage(`Successfully created ${res.chunkCount} chunks.`);
        setTimeout(() => {
          onSuccess(res.projectId);
        }, 500);
      } else {
        if (!sourceUrl.trim()) {
          throw new Error(
            sourceType === 'url'
              ? 'Please enter a webpage URL to ingest.'
              : 'Please enter a GitHub repository URL.'
          );
        }
        setStatusMessage(
          sourceType === 'url'
            ? 'Fetching webpage & generating vector embeddings...'
            : 'Fetching GitHub README/docs & embedding repository...'
        );
        const res = await createProjectWithUrl(name.trim(), sourceType, sourceUrl.trim());
        setStatusMessage(`Successfully created ${res.chunkCount} chunks.`);
        setTimeout(() => {
          onSuccess(res.projectId);
        }, 500);
      }
    } catch (err: any) {
      setErrorMessage(err.message || 'An error occurred during ingestion.');
      setStatusMessage(null);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3 className="modal-title">Create New Knowledge Base</h3>
          <button className="btn-modal-close" onClick={onClose} disabled={isLoading}>
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="modal-body">
            {errorMessage && (
              <div className="status-banner error">
                <AlertCircle size={16} />
                <span>{errorMessage}</span>
              </div>
            )}

            {statusMessage && isLoading && (
              <div className="status-banner loading">
                <Loader2 size={16} className="spinner" />
                <span>{statusMessage}</span>
              </div>
            )}

            <div className="form-group">
              <label className="form-label">Knowledge Base Name</label>
              <input
                type="text"
                id="input-project-name"
                className="form-input"
                placeholder="e.g. NexusTrade Architecture, Forex Academy Guide"
                value={name}
                onChange={(e) => setName(e.target.value)}
                disabled={isLoading}
                required
              />
            </div>

            <div className="form-group">
              <label className="form-label">Ingestion Source Type</label>
              <div className="source-type-tabs">
                <button
                  type="button"
                  id="tab-source-file"
                  className={`source-type-tab ${sourceType === 'file' ? 'active' : ''}`}
                  onClick={() => setSourceType('file')}
                  disabled={isLoading}
                >
                  <FileText size={20} />
                  <span style={{ fontSize: '0.8rem', fontWeight: 600 }}>File Upload</span>
                </button>
                <button
                  type="button"
                  id="tab-source-url"
                  className={`source-type-tab ${sourceType === 'url' ? 'active' : ''}`}
                  onClick={() => setSourceType('url')}
                  disabled={isLoading}
                >
                  <Globe size={20} />
                  <span style={{ fontSize: '0.8rem', fontWeight: 600 }}>Web URL</span>
                </button>
                <button
                  type="button"
                  id="tab-source-github"
                  className={`source-type-tab ${sourceType === 'github' ? 'active' : ''}`}
                  onClick={() => setSourceType('github')}
                  disabled={isLoading}
                >
                  <GitBranch size={20} />
                  <span style={{ fontSize: '0.8rem', fontWeight: 600 }}>GitHub Repo</span>
                </button>
              </div>
            </div>

            {sourceType === 'file' && (
              <div className="form-group">
                <label className="form-label">Select PDF or Plain Text Document</label>
                <label className={`file-dropzone ${selectedFile ? 'has-file' : ''}`}>
                  <input
                    type="file"
                    id="input-file-upload"
                    accept=".pdf,.txt,.md,.markdown,.json,.csv"
                    style={{ display: 'none' }}
                    onChange={handleFileChange}
                    disabled={isLoading}
                  />
                  {selectedFile ? (
                    <>
                      <FileCheck size={28} color="var(--accent-emerald)" />
                      <div style={{ textAlign: 'center' }}>
                        <div style={{ fontWeight: 600, color: 'var(--accent-emerald)' }}>{selectedFile.name}</div>
                        <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                          {(selectedFile.size / 1024).toFixed(1)} KB • Click to change file
                        </div>
                      </div>
                    </>
                  ) : (
                    <>
                      <Upload size={28} color="var(--primary)" />
                      <div style={{ textAlign: 'center' }}>
                        <div style={{ fontWeight: 600 }}>Click to browse or drop file here</div>
                        <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                          Supports PDF, Markdown (.md), and plain text (.txt)
                        </div>
                      </div>
                    </>
                  )}
                </label>
              </div>
            )}

            {sourceType === 'url' && (
              <div className="form-group">
                <label className="form-label">Webpage URL</label>
                <input
                  type="url"
                  id="input-source-url"
                  className="form-input"
                  placeholder="https://example.com/docs or https://wikipedia.org/wiki/..."
                  value={sourceUrl}
                  onChange={(e) => setSourceUrl(e.target.value)}
                  disabled={isLoading}
                  required
                />
                <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                  Cortex will fetch the page, strip boilerplates, and extract clean readable text.
                </span>
              </div>
            )}

            {sourceType === 'github' && (
              <div className="form-group">
                <label className="form-label">Public GitHub Repository URL</label>
                <input
                  type="text"
                  id="input-source-github"
                  className="form-input"
                  placeholder="https://github.com/expressjs/express or owner/repo"
                  value={sourceUrl}
                  onChange={(e) => setSourceUrl(e.target.value)}
                  disabled={isLoading}
                  required
                />
                <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                  Cortex will pull the README and all documentation files under the <code>docs/</code> directory.
                </span>
              </div>
            )}
          </div>

          <div className="modal-footer">
            <button
              type="button"
              className="btn-secondary"
              onClick={onClose}
              disabled={isLoading}
            >
              Cancel
            </button>
            <button
              type="submit"
              id="btn-submit-ingest"
              className="btn-primary"
              disabled={isLoading}
            >
              {isLoading ? (
                <>
                  <Loader2 size={16} className="spinner" />
                  <span>Ingesting & Embedding...</span>
                </>
              ) : (
                <>
                  <CheckCircle2 size={16} />
                  <span>Ingest & Create</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
