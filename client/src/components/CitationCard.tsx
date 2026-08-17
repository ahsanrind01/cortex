import React, { useState } from 'react';
import { FileText, ExternalLink, ChevronDown, ChevronUp, Quote, GitBranch, Bookmark } from 'lucide-react';
import { SourceCitation } from '../types.js';

interface CitationCardProps {
  sources: SourceCitation[];
}

export const CitationCard: React.FC<CitationCardProps> = ({ sources }) => {
  const [expandedIndex, setExpandedIndex] = useState<number | null>(null);

  if (!sources || sources.length === 0) return null;

  const toggleExpand = (idx: number) => {
    setExpandedIndex(expandedIndex === idx ? null : idx);
  };

  return (
    <div className="citations-section">
      <div className="citations-header">
        <Quote size={14} />
        <span>Grounded Citations ({sources.length})</span>
      </div>
      <div className="citations-list">
        {sources.map((source, index) => {
          const isExpanded = expandedIndex === index;
          const isUrl = source.sourceName.startsWith('http');
          const isGitHub = !!source.githubUrl;

          // Format clean line range display
          let lineRangeLabel = '';
          if (source.startLine && source.endLine) {
            lineRangeLabel = `L${source.startLine}–L${source.endLine}`;
          } else if (source.startLine) {
            lineRangeLabel = `L${source.startLine}`;
          }

          return (
            <div key={index} className="citation-card">
              <div 
                className="citation-top" 
                onClick={() => toggleExpand(index)}
                style={{ cursor: 'pointer' }}
              >
                <div className="citation-source-name" style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                  {isGitHub ? <GitBranch size={13} color="var(--primary)" /> : <FileText size={13} />}
                  
                  {isGitHub ? (
                    <a
                      href={source.githubUrl}
                      target="_blank"
                      rel="noreferrer"
                      onClick={(e) => e.stopPropagation()}
                      style={{
                        color: 'var(--primary)',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                        textDecoration: 'none',
                        fontWeight: 600,
                      }}
                      title="Open file & lines on GitHub"
                    >
                      <span>{source.sourceName}</span>
                      {lineRangeLabel && (
                        <span
                          style={{
                            fontSize: '11px',
                            background: 'var(--primary-alpha)',
                            padding: '1px 5px',
                            borderRadius: '4px',
                            fontFamily: 'var(--font-mono)',
                          }}
                        >
                          {lineRangeLabel}
                        </span>
                      )}
                      <ExternalLink size={11} />
                    </a>
                  ) : (
                    <span>{source.sourceName}</span>
                  )}

                  {isUrl && !isGitHub && (
                    <a
                      href={source.sourceName}
                      target="_blank"
                      rel="noreferrer"
                      onClick={(e) => e.stopPropagation()}
                      style={{ color: 'var(--accent-cyan)', display: 'inline-flex', alignItems: 'center', gap: '2px' }}
                      title="Open source URL"
                    >
                      <ExternalLink size={12} />
                    </a>
                  )}
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  {source.similarity !== undefined && (
                    <span className="citation-badge">
                      {Math.round(source.similarity * 100)}% match
                    </span>
                  )}
                  {isExpanded ? <ChevronUp size={14} color="#94a3b8" /> : <ChevronDown size={14} color="#94a3b8" />}
                </div>
              </div>

              {/* Section Heading Badge (cheerio or markdown parsed) */}
              {source.sectionHeading && (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px',
                    fontSize: '11px',
                    color: 'var(--text-secondary)',
                    padding: '2px 0 4px',
                    fontStyle: 'italic',
                  }}
                >
                  <Bookmark size={11} color="var(--accent-cyan)" />
                  <span>Section: <strong>{source.sectionHeading}</strong></span>
                </div>
              )}

              <p className="citation-snippet">
                "{source.snippet}"
              </p>
            </div>
          );
        })}
      </div>
    </div>
  );
};
