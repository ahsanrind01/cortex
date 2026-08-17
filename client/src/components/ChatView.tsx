import React, { useState, useRef, useEffect, useCallback } from 'react';
import { 
  Send, 
  Bot, 
  User, 
  Sparkles, 
  Layers, 
  ArrowRight, 
  Loader2, 
  FileText,
  Globe,
  GitBranch,
  MessageSquarePlus,
  History,
  Trash2,
  ShieldCheck,
  ShieldAlert,
  ShieldQuestion,
  Download,
  Copy,
  Check,
  Plus,
  RefreshCw,
  X,
  Upload,
} from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import { Project, ChatMessage, Conversation, ConfidenceSignal, ServerMessage, ProjectSource, IngestionSourceType } from '../types.js';
import {
  askQuestionStream,
  createConversation,
  fetchConversations,
  fetchMessages,
  deleteConversation,
  exportConversationMarkdown,
  fetchProjectSources,
  addSourceFile,
  addSourceUrl,
  deleteProjectSource,
  syncProjectSource,
} from '../api.js';
import { CitationCard } from './CitationCard.js';

interface ChatViewProps {
  project: Project | null;
  onOpenNewProjectModal: () => void;
  onProjectUpdated?: () => void;
}

/**
 * Renders a confidence badge (🟢 High / 🟡 Medium / 🔴 Low)
 */
function ConfidenceBadge({ confidence }: { confidence?: ConfidenceSignal }) {
  if (!confidence) return null;

  const config = {
    high: { icon: ShieldCheck, color: '#22c55e', label: 'High Confidence', bg: 'rgba(34,197,94,0.12)' },
    medium: { icon: ShieldAlert, color: '#eab308', label: 'Medium Confidence', bg: 'rgba(234,179,8,0.12)' },
    low: { icon: ShieldQuestion, color: '#ef4444', label: 'Low Confidence', bg: 'rgba(239,68,68,0.12)' },
  };

  const c = config[confidence.level];
  const Icon = c.icon;

  return (
    <div
      className="confidence-badge"
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '4px',
        padding: '2px 8px',
        borderRadius: '12px',
        fontSize: '11px',
        fontWeight: 600,
        color: c.color,
        background: c.bg,
        marginTop: '4px',
      }}
      title={`Top similarity: ${confidence.topSimilarity} | Avg: ${confidence.avgSimilarity}`}
    >
      <Icon size={12} />
      <span>{c.label}</span>
    </div>
  );
}

export const ChatView: React.FC<ChatViewProps> = ({
  project,
  onOpenNewProjectModal,
  onProjectUpdated,
}) => {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [inputValue, setInputValue] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [showConversationList, setShowConversationList] = useState(false);
  const [copiedMessageId, setCopiedMessageId] = useState<string | null>(null);

  // Multi-source state
  const [sources, setSources] = useState<ProjectSource[]>([]);
  const [showSourcesModal, setShowSourcesModal] = useState(false);
  const [showAddSourceModal, setShowAddSourceModal] = useState(false);
  const [addSourceType, setAddSourceType] = useState<IngestionSourceType>('file');
  const [addSourceUrlVal, setAddSourceUrlVal] = useState('');
  const [addSourceFileVal, setAddSourceFileVal] = useState<File | null>(null);
  const [addSourceAutoSync, setAddSourceAutoSync] = useState(false);
  const [isAddingSource, setIsAddingSource] = useState(false);
  const [syncingSourceId, setSyncingSourceId] = useState<string | null>(null);
  const [addSourceError, setAddSourceError] = useState<string | null>(null);

  const messagesEndRef = useRef<HTMLDivElement>(null);

  const loadSources = useCallback(async (projectId: string) => {
    try {
      const data = await fetchProjectSources(projectId);
      setSources(data);
    } catch (err) {
      console.error('Failed to load sources:', err);
    }
  }, []);

  // Load conversations and sources when project changes
  useEffect(() => {
    if (project) {
      setMessages([]);
      setActiveConversationId(null);
      setShowConversationList(false);
      setShowSourcesModal(false);
      loadConversations(project.id);
      loadSources(project.id);
    }
  }, [project?.id]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isLoading]);

  const loadConversations = useCallback(async (projectId: string) => {
    try {
      const convs = await fetchConversations(projectId);
      setConversations(convs);
    } catch (err) {
      console.error('Failed to load conversations:', err);
    }
  }, []);

  const loadConversationMessages = useCallback(
    async (conversationId: string) => {
      if (!project) return;
      try {
        const serverMsgs: ServerMessage[] = await fetchMessages(project.id, conversationId);
        const chatMsgs: ChatMessage[] = serverMsgs.map((m) => ({
          id: m.id,
          sender: m.role,
          text: m.content,
          timestamp: new Date(m.created_at).toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit',
          }),
          sources: m.role === 'assistant' ? m.sources : undefined,
          confidence:
            m.role === 'assistant' && m.confidence
              ? { level: m.confidence, avgSimilarity: 0, topSimilarity: 0 }
              : undefined,
        }));
        setMessages(chatMsgs);
        setActiveConversationId(conversationId);
        setShowConversationList(false);
      } catch (err) {
        console.error('Failed to load messages:', err);
      }
    },
    [project]
  );

  const handleNewConversation = useCallback(async () => {
    if (!project) return;
    setMessages([]);
    setActiveConversationId(null);
    setShowConversationList(false);
  }, [project]);

  const handleDeleteConversation = useCallback(
    async (convId: string, e: React.MouseEvent) => {
      e.stopPropagation();
      if (!project) return;
      try {
        await deleteConversation(project.id, convId);
        setConversations((prev) => prev.filter((c) => c.id !== convId));
        if (activeConversationId === convId) {
          setMessages([]);
          setActiveConversationId(null);
        }
      } catch (err) {
        console.error('Failed to delete conversation:', err);
      }
    },
    [project, activeConversationId]
  );

  const handleExportMarkdown = async () => {
    if (!project || !activeConversationId) {
      alert('Please select or start a conversation first to export it.');
      return;
    }
    try {
      const mdContent = await exportConversationMarkdown(project.id, activeConversationId);
      const blob = new Blob([mdContent], { type: 'text/markdown;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `cortex-${project.name.toLowerCase().replace(/\s+/g, '-')}-chat.md`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err: any) {
      alert(`Export failed: ${err.message}`);
    }
  };

  const handleCopyAnswer = (msg: ChatMessage) => {
    let copyText = msg.text;
    if (msg.sources && msg.sources.length > 0) {
      copyText += '\n\n**Citations & Sources:**\n';
      msg.sources.forEach((s, idx) => {
        const link = s.githubUrl ? ` [View Code](${s.githubUrl})` : '';
        copyText += `${idx + 1}. ${s.sourceName}${link} — "${s.snippet.replace(/\n/g, ' ')}"\n`;
      });
    }

    navigator.clipboard.writeText(copyText).then(() => {
      setCopiedMessageId(msg.id);
      setTimeout(() => setCopiedMessageId(null), 2000);
    });
  };

  const handleAddSource = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!project) return;

    setIsAddingSource(true);
    setAddSourceError(null);

    try {
      if (addSourceType === 'file') {
        if (!addSourceFileVal) {
          throw new Error('Please select a file to upload.');
        }
        await addSourceFile(project.id, addSourceFileVal, addSourceAutoSync);
      } else {
        if (!addSourceUrlVal.trim()) {
          throw new Error('Please provide a valid URL.');
        }
        await addSourceUrl(project.id, addSourceType, addSourceUrlVal.trim(), addSourceAutoSync);
      }

      setShowAddSourceModal(false);
      setAddSourceUrlVal('');
      setAddSourceFileVal(null);
      await loadSources(project.id);
      if (onProjectUpdated) onProjectUpdated();
    } catch (err: any) {
      setAddSourceError(err.message || 'Failed to add source');
    } finally {
      setIsAddingSource(false);
    }
  };

  const handleDeleteSource = async (sourceId: string) => {
    if (!project) return;
    if (!confirm('Are you sure you want to remove this source and its indexed chunks?')) return;

    try {
      await deleteProjectSource(project.id, sourceId);
      await loadSources(project.id);
      if (onProjectUpdated) onProjectUpdated();
    } catch (err: any) {
      alert(`Failed to delete source: ${err.message}`);
    }
  };

  const handleSyncSource = async (sourceId: string) => {
    if (!project) return;
    setSyncingSourceId(sourceId);

    try {
      const res = await syncProjectSource(project.id, sourceId);
      alert(`✅ Re-sync complete: +${res.added} new, -${res.removed} removed, total ${res.total} chunks.`);
      await loadSources(project.id);
      if (onProjectUpdated) onProjectUpdated();
    } catch (err: any) {
      alert(`Sync error: ${err.message}`);
    } finally {
      setSyncingSourceId(null);
    }
  };

  const handleSend = async (textToSend?: string) => {
    const query = (textToSend || inputValue).trim();
    if (!query || !project || isLoading) return;

    let convId = activeConversationId;
    if (!convId) {
      try {
        const conv = await createConversation(project.id);
        convId = conv.id;
        setActiveConversationId(convId);
        setConversations((prev) => [conv, ...prev]);
      } catch (err) {
        console.error('Failed to create conversation:', err);
      }
    }

    const userMessage: ChatMessage = {
      id: `user-${Date.now()}`,
      sender: 'user',
      text: query,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    const assistantMsgId = `assistant-${Date.now()}`;
    const initialAssistantMessage: ChatMessage = {
      id: assistantMsgId,
      sender: 'assistant',
      text: '',
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      sources: [],
      isLoading: true,
    };

    setMessages((prev) => [...prev, userMessage, initialAssistantMessage]);
    setInputValue('');
    setIsLoading(true);

    await askQuestionStream(
      project.id,
      query,
      {
        onSources: (sources) => {
          setMessages((prev) =>
            prev.map((msg) =>
              msg.id === assistantMsgId ? { ...msg, sources } : msg
            )
          );
        },
        onConfidence: (confidence) => {
          setMessages((prev) =>
            prev.map((msg) =>
              msg.id === assistantMsgId ? { ...msg, confidence } : msg
            )
          );
        },
        onDelta: (textChunk) => {
          setMessages((prev) =>
            prev.map((msg) =>
              msg.id === assistantMsgId
                ? { ...msg, text: msg.text + textChunk, isLoading: false }
                : msg
            )
          );
        },
        onDone: () => {
          setMessages((prev) =>
            prev.map((msg) =>
              msg.id === assistantMsgId ? { ...msg, isLoading: false } : msg
            )
          );
          setIsLoading(false);
          if (project) loadConversations(project.id);
        },
        onError: (err) => {
          setMessages((prev) =>
            prev.map((msg) =>
              msg.id === assistantMsgId
                ? {
                    ...msg,
                    text: `⚠️ **Error querying knowledge base:** ${err.message || 'Unknown error occurred'}`,
                    isError: true,
                    isLoading: false,
                  }
                : msg
            )
          );
          setIsLoading(false);
        },
      },
      convId || undefined
    );
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const getSourceIcon = (type: string) => {
    switch (type) {
      case 'file':
        return <FileText size={14} />;
      case 'url':
        return <Globe size={14} />;
      case 'github':
        return <GitBranch size={14} />;
      default:
        return <Layers size={14} />;
    }
  };

  const sampleQuestions = [
    'What are the core principles or architecture detailed in this knowledge base?',
    'Summarize the main requirements, rules, and guidelines mentioned.',
    'What key components, functions, or steps are explained in the text?',
    'Can you list any specific parameters, policies, or configurations mentioned?',
  ];

  if (!project) {
    return (
      <main className="main-content">
        <div className="empty-chat-state" style={{ margin: 'auto' }}>
          <div className="empty-chat-icon">
            <Layers size={32} />
          </div>
          <h2>Welcome to Cortex RAG</h2>
          <p>
            Select an existing knowledge base from the sidebar or ingest a new document, URL, or GitHub repository.
          </p>
          <button 
            id="btn-empty-state-new"
            className="btn-primary" 
            onClick={onOpenNewProjectModal}
          >
            Create Your First Knowledge Base
          </button>
        </div>
      </main>
    );
  }

  return (
    <main className="main-content">
      {/* Header */}
      <header className="app-header">
        <div className="header-project-info">
          <h2 className="header-title" id="active-project-name">{project.name}</h2>
          <button
            className="header-source-pill"
            onClick={() => setShowSourcesModal(true)}
            style={{ cursor: 'pointer', border: '1px solid var(--border)', background: 'transparent' }}
            title="View & manage knowledge sources"
          >
            {getSourceIcon(project.source_type)}
            <span>{sources.length > 0 ? `${sources.length} sources` : project.source_info || project.source_type}</span>
          </button>
          <div className="header-source-pill" style={{ fontFamily: 'var(--font-mono)' }}>
            <span>{project.chunk_count} chunks</span>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          {/* Add source button */}
          <button
            className="btn-secondary"
            onClick={() => setShowAddSourceModal(true)}
            style={{ padding: '6px 12px', fontSize: '12px', display: 'flex', alignItems: 'center', gap: '4px' }}
            title="Add another source to this knowledge base"
          >
            <Plus size={14} />
            <span>Add Source</span>
          </button>

          {/* Export Conversation */}
          {activeConversationId && (
            <button
              className="btn-icon"
              onClick={handleExportMarkdown}
              title="Export Conversation as Markdown"
              style={{
                background: 'transparent',
                border: '1px solid var(--border)',
                borderRadius: '8px',
                padding: '6px',
                cursor: 'pointer',
                color: 'var(--text-secondary)',
                display: 'flex',
                alignItems: 'center',
              }}
            >
              <Download size={16} />
            </button>
          )}

          {/* Conversation history toggle */}
          <button
            className="btn-icon"
            onClick={() => setShowConversationList(!showConversationList)}
            title="Conversation history"
            style={{
              background: showConversationList ? 'var(--primary-alpha)' : 'transparent',
              border: '1px solid var(--border)',
              borderRadius: '8px',
              padding: '6px',
              cursor: 'pointer',
              color: 'var(--text-secondary)',
              display: 'flex',
              alignItems: 'center',
            }}
          >
            <History size={16} />
          </button>

          <button
            className="btn-icon"
            onClick={handleNewConversation}
            title="New conversation"
            style={{
              background: 'transparent',
              border: '1px solid var(--border)',
              borderRadius: '8px',
              padding: '6px',
              cursor: 'pointer',
              color: 'var(--text-secondary)',
              display: 'flex',
              alignItems: 'center',
            }}
          >
            <MessageSquarePlus size={16} />
          </button>

          <div className="header-status-indicator">
            <div className="status-dot"></div>
            <span>Grounded RAG</span>
          </div>
        </div>
      </header>

      {/* Conversation history dropdown */}
      {showConversationList && (
        <div
          style={{
            background: 'var(--surface)',
            border: '1px solid var(--border)',
            borderRadius: '12px',
            margin: '0 16px 8px',
            padding: '8px',
            maxHeight: '200px',
            overflowY: 'auto',
          }}
        >
          {conversations.length === 0 ? (
            <div style={{ padding: '12px', textAlign: 'center', color: 'var(--text-secondary)', fontSize: '13px' }}>
              No conversations yet
            </div>
          ) : (
            conversations.map((conv) => (
              <div
                key={conv.id}
                onClick={() => loadConversationMessages(conv.id)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '8px 12px',
                  borderRadius: '8px',
                  cursor: 'pointer',
                  background: conv.id === activeConversationId ? 'var(--primary-alpha)' : 'transparent',
                }}
              >
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: '13px', fontWeight: 500, color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {conv.title}
                  </div>
                  <div style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>
                    {new Date(conv.updated_at).toLocaleDateString()}
                  </div>
                </div>
                <button
                  onClick={(e) => handleDeleteConversation(conv.id, e)}
                  style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)', padding: '4px', display: 'flex', opacity: 0.5 }}
                  title="Delete conversation"
                >
                  <Trash2 size={13} />
                </button>
              </div>
            ))
          )}
        </div>
      )}

      {/* Sources Management Modal */}
      {showSourcesModal && (
        <div className="modal-overlay" onClick={() => setShowSourcesModal(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '560px' }}>
            <div className="modal-header">
              <h3 style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Layers size={18} color="var(--primary)" />
                Knowledge Sources for {project.name}
              </h3>
              <button className="btn-close" onClick={() => setShowSourcesModal(false)}>
                <X size={18} />
              </button>
            </div>

            <div style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {sources.length === 0 ? (
                <p style={{ color: 'var(--text-secondary)', fontSize: '13px' }}>No active sources indexed.</p>
              ) : (
                sources.map((s) => (
                  <div
                    key={s.id}
                    style={{
                      background: 'rgba(255,255,255,0.03)',
                      border: '1px solid var(--border)',
                      borderRadius: '8px',
                      padding: '12px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '12px',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flex: 1, minWidth: 0 }}>
                      <div style={{ color: 'var(--primary)' }}>{getSourceIcon(s.source_type)}</div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {s.source_info}
                        </div>
                        <div style={{ fontSize: '11px', color: 'var(--text-secondary)', display: 'flex', gap: '8px', marginTop: '2px' }}>
                          <span>{s.chunk_count} chunks</span>
                          {s.auto_sync && <span style={{ color: '#22c55e' }}>• Auto-sync active</span>}
                          {s.last_synced_at && <span>• Synced {new Date(s.last_synced_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>}
                        </div>
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      {s.source_type !== 'file' && (
                        <button
                          className="btn-icon"
                          onClick={() => handleSyncSource(s.id)}
                          disabled={syncingSourceId === s.id}
                          title="Re-sync source differentially"
                          style={{ border: '1px solid var(--border)', padding: '6px', borderRadius: '6px' }}
                        >
                          {syncingSourceId === s.id ? (
                            <Loader2 size={13} className="spinner" />
                          ) : (
                            <RefreshCw size={13} />
                          )}
                        </button>
                      )}
                      <button
                        className="btn-icon"
                        onClick={() => handleDeleteSource(s.id)}
                        title="Delete source"
                        style={{ border: '1px solid var(--border)', padding: '6px', borderRadius: '6px', color: '#ef4444' }}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                ))
              )}

              <button
                className="btn-primary"
                onClick={() => {
                  setShowSourcesModal(false);
                  setShowAddSourceModal(true);
                }}
                style={{ marginTop: '8px', width: '100%', justifyContent: 'center' }}
              >
                <Plus size={16} />
                <span>Add Another Source</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add Source Modal */}
      {showAddSourceModal && (
        <div className="modal-overlay" onClick={() => setShowAddSourceModal(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '520px' }}>
            <div className="modal-header">
              <h3>Add Source to {project.name}</h3>
              <button className="btn-close" onClick={() => setShowAddSourceModal(false)}>
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleAddSource} style={{ padding: '16px' }}>
              {addSourceError && (
                <div style={{ background: 'rgba(239,68,68,0.15)', color: '#ef4444', padding: '8px 12px', borderRadius: '6px', fontSize: '13px', marginBottom: '12px' }}>
                  {addSourceError}
                </div>
              )}

              <div className="source-type-selector" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px', marginBottom: '16px' }}>
                {(['file', 'url', 'github'] as IngestionSourceType[]).map((type) => (
                  <button
                    key={type}
                    type="button"
                    className={`source-type-card ${addSourceType === type ? 'active' : ''}`}
                    onClick={() => setAddSourceType(type)}
                    style={{
                      padding: '10px',
                      borderRadius: '8px',
                      border: addSourceType === type ? '1px solid var(--primary)' : '1px solid var(--border)',
                      background: addSourceType === type ? 'var(--primary-alpha)' : 'transparent',
                      color: addSourceType === type ? 'var(--primary)' : 'var(--text-secondary)',
                      cursor: 'pointer',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      gap: '4px',
                      fontSize: '12px',
                    }}
                  >
                    {getSourceIcon(type)}
                    <span style={{ textTransform: 'capitalize' }}>{type}</span>
                  </button>
                ))}
              </div>

              {addSourceType === 'file' ? (
                <div style={{ marginBottom: '16px' }}>
                  <label className="form-label" style={{ display: 'block', fontSize: '12px', marginBottom: '6px' }}>Upload Document (PDF, MD, TXT)</label>
                  <input
                    type="file"
                    accept=".pdf,.txt,.md,.markdown"
                    onChange={(e) => setAddSourceFileVal(e.target.files?.[0] || null)}
                    required
                  />
                </div>
              ) : (
                <div style={{ marginBottom: '16px' }}>
                  <label className="form-label" style={{ display: 'block', fontSize: '12px', marginBottom: '6px' }}>
                    {addSourceType === 'github' ? 'GitHub Repository URL' : 'Website Documentation URL'}
                  </label>
                  <input
                    type="url"
                    className="form-input"
                    placeholder={addSourceType === 'github' ? 'https://github.com/owner/repo' : 'https://example.com/docs'}
                    value={addSourceUrlVal}
                    onChange={(e) => setAddSourceUrlVal(e.target.value)}
                    required
                    style={{ width: '100%', padding: '8px 12px', borderRadius: '6px', border: '1px solid var(--border)', background: 'var(--surface)' }}
                  />
                </div>
              )}

              {addSourceType !== 'file' && (
                <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', color: 'var(--text-secondary)', marginBottom: '16px', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={addSourceAutoSync}
                    onChange={(e) => setAddSourceAutoSync(e.target.checked)}
                  />
                  <span>Enable periodic auto re-sync for live updates</span>
                </label>
              )}

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                <button type="button" className="btn-secondary" onClick={() => setShowAddSourceModal(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn-primary" disabled={isAddingSource}>
                  {isAddingSource ? <Loader2 size={16} className="spinner" /> : <Upload size={16} />}
                  <span>{isAddingSource ? 'Indexing...' : 'Index Source'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Chat messages container */}
      <div className="chat-container">
        <div className="messages-area">
          {messages.length === 0 ? (
            <div className="empty-chat-state">
              <div className="empty-chat-icon">
                <Sparkles size={30} />
              </div>
              <h2>Ask Cortex anything about this knowledge base</h2>
              <p>
                Answers are synthesized strictly from the {project.chunk_count} ingested chunks across {sources.length || 1} source(s) with verifiable citations.
              </p>
              <div className="sample-prompts-grid">
                {sampleQuestions.map((q, idx) => (
                  <div
                    key={idx}
                    className="sample-prompt-card"
                    onClick={() => handleSend(q)}
                  >
                    <span>{q}</span>
                    <ArrowRight size={14} color="var(--primary)" />
                  </div>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg) => (
              <div key={msg.id} className={`message-wrapper ${msg.sender}`}>
                <div className={`avatar ${msg.sender}`}>
                  {msg.sender === 'assistant' ? <Bot size={20} /> : <User size={20} />}
                </div>
                <div className="message-body">
                  <div className="message-bubble" style={{ position: 'relative' }}>
                    {msg.isLoading && !msg.text ? (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <Loader2 size={16} className="spinner" color="var(--primary)" />
                        <span style={{ color: 'var(--text-secondary)' }}>Searching vector embeddings & generating response...</span>
                      </div>
                    ) : (
                      <>
                        <ReactMarkdown>{msg.text}</ReactMarkdown>
                        {msg.sender === 'assistant' && !msg.isLoading && (
                          <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '8px' }}>
                            <button
                              onClick={() => handleCopyAnswer(msg)}
                              style={{
                                background: 'transparent',
                                border: 'none',
                                color: 'var(--text-secondary)',
                                cursor: 'pointer',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px',
                                fontSize: '11px',
                                opacity: 0.8,
                              }}
                              title="Copy answer with citations"
                            >
                              {copiedMessageId === msg.id ? (
                                <>
                                  <Check size={12} color="#22c55e" />
                                  <span style={{ color: '#22c55e' }}>Copied!</span>
                                </>
                              ) : (
                                <>
                                  <Copy size={12} />
                                  <span>Copy with Citations</span>
                                </>
                              )}
                            </button>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                  {msg.sender === 'assistant' && msg.confidence && !msg.isLoading && (
                    <ConfidenceBadge confidence={msg.confidence} />
                  )}
                  {msg.sources && msg.sources.length > 0 && (
                    <CitationCard sources={msg.sources} />
                  )}
                </div>
              </div>
            ))
          )}

          <div ref={messagesEndRef} />
        </div>

        {/* Input Bar */}
        <div className="chat-input-area">
          <div className="chat-input-wrapper">
            <input
              type="text"
              id="input-chat-query"
              className="chat-input"
              placeholder={`Ask a question about ${project.name}...`}
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              onKeyDown={handleKeyDown}
              disabled={isLoading}
              autoFocus
            />
            <button
              id="btn-send-message"
              className="btn-send"
              onClick={() => handleSend()}
              disabled={isLoading || !inputValue.trim()}
              title="Send message"
            >
              {isLoading ? <Loader2 size={18} className="spinner" /> : <Send size={18} />}
            </button>
          </div>
        </div>
      </div>
    </main>
  );
};
