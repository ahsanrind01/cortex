import React, { useState } from 'react';
import { 
  Plus, 
  Database, 
  FileText, 
  Globe, 
  GitBranch, 
  Trash2, 
  Layers, 
  Cpu,
  Key,
  X,
  Check,
} from 'lucide-react';
import { Project, IngestionSourceType } from '../types.js';
import { getApiKey, saveApiKey } from '../api.js';

interface SidebarProps {
  projects: Project[];
  activeProject: Project | null;
  onSelectProject: (project: Project) => void;
  onOpenNewProjectModal: () => void;
  onDeleteProject: (projectId: string) => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  projects,
  activeProject,
  onSelectProject,
  onOpenNewProjectModal,
  onDeleteProject,
}) => {
  const [showKeyModal, setShowKeyModal] = useState(false);
  const [apiKeyInput, setApiKeyInput] = useState(getApiKey());
  const [keySaved, setKeySaved] = useState(false);

  const getSourceIcon = (type: IngestionSourceType | string) => {
    switch (type) {
      case 'file':
        return <FileText size={16} className="project-icon" />;
      case 'url':
        return <Globe size={16} className="project-icon" />;
      case 'github':
        return <GitBranch size={16} className="project-icon" />;
      default:
        return <Database size={16} className="project-icon" />;
    }
  };

  const handleSaveKey = (e: React.FormEvent) => {
    e.preventDefault();
    saveApiKey(apiKeyInput.trim());
    setKeySaved(true);
    setTimeout(() => {
      setKeySaved(false);
      setShowKeyModal(false);
    }, 1200);
  };

  return (
    <aside className="sidebar">
      <div className="sidebar-header">
        <div className="brand-logo">
          <div className="logo-icon-wrapper">
            <Cpu size={22} color="white" />
          </div>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span className="brand-name">CORTEX</span>
              <span className="brand-badge">RAG</span>
            </div>
          </div>
        </div>
      </div>

      <div className="sidebar-action">
        <button 
          id="btn-new-project"
          className="btn-new-project" 
          onClick={onOpenNewProjectModal}
        >
          <Plus size={18} />
          <span>New Knowledge Base</span>
        </button>
      </div>

      <div className="sidebar-projects-list">
        <div className="projects-section-title">Knowledge Bases ({projects.length})</div>
        {projects.length === 0 ? (
          <div style={{ padding: '20px 10px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.85rem' }}>
            No knowledge bases yet. Click the button above to ingest your first source.
          </div>
        ) : (
          projects.map((proj) => {
            const isActive = activeProject?.id === proj.id;
            return (
              <div
                key={proj.id}
                id={`project-item-${proj.id}`}
                className={`project-item ${isActive ? 'active' : ''}`}
                onClick={() => onSelectProject(proj)}
              >
                <div className="project-item-info">
                  {getSourceIcon(proj.source_type)}
                  <div className="project-details">
                    <div className="project-title" title={proj.name}>
                      {proj.name}
                    </div>
                    <div className="project-meta">
                      <span className="project-badge">{proj.chunk_count} chunks</span>
                      <span>•</span>
                      <span>{proj.source_type.toUpperCase()}</span>
                    </div>
                  </div>
                </div>
                <button
                  className="btn-delete-project"
                  title="Delete knowledge base"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (confirm(`Delete '${proj.name}' and all its embeddings?`)) {
                      onDeleteProject(proj.id);
                    }
                  }}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            );
          })
        )}
      </div>

      <div className="sidebar-footer">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
          <button
            onClick={() => {
              setApiKeyInput(getApiKey());
              setShowKeyModal(true);
            }}
            style={{
              background: 'transparent',
              border: 'none',
              color: 'var(--text-secondary)',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              fontSize: '12px',
              padding: '4px',
            }}
            title="Configure API Key"
          >
            <Key size={13} />
            <span>{getApiKey() ? 'API Key Configured' : 'Set API Key'}</span>
          </button>
        </div>

        <div className="tech-badge-row">
          <span style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
            <Layers size={13} color="var(--primary)" /> pgvector
          </span>
          <span style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
            <Cpu size={13} color="var(--accent-cyan)" /> LLM RAG
          </span>
        </div>
      </div>

      {/* API Key Modal */}
      {showKeyModal && (
        <div className="modal-overlay" onClick={() => setShowKeyModal(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '440px' }}>
            <div className="modal-header">
              <h3 style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Key size={18} color="var(--primary)" />
                API & Access Key
              </h3>
              <button className="btn-close" onClick={() => setShowKeyModal(false)}>
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveKey} style={{ padding: '16px' }}>
              <p style={{ color: 'var(--text-secondary)', fontSize: '13px', marginBottom: '12px' }}>
                Enter your personal Cortex API key (<code>ctx_...</code>) or a demo access key.
              </p>
              <input
                type="text"
                className="form-input"
                placeholder="ctx_... or demo access key"
                value={apiKeyInput}
                onChange={(e) => setApiKeyInput(e.target.value)}
                style={{ width: '100%', padding: '8px 12px', borderRadius: '6px', border: '1px solid var(--border)', background: 'var(--surface)', marginBottom: '16px' }}
              />

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                <button type="button" className="btn-secondary" onClick={() => setShowKeyModal(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn-primary">
                  {keySaved ? <Check size={16} color="#22c55e" /> : null}
                  <span>{keySaved ? 'Saved!' : 'Save Key'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </aside>
  );
};
