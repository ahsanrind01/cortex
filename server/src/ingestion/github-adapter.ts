import { CONFIG } from '../config.js';
import { ExtractedDocument, IngestionSource } from './types.js';

interface GitHubFileItem {
  name: string;
  path: string;
  type: 'file' | 'dir';
  download_url: string | null;
  url: string;
}

export class GitHubAdapter implements IngestionSource {
  private repoUrl: string;
  private owner: string = '';
  private repo: string = '';
  private token: string;

  constructor(repoUrl: string, token: string = CONFIG.GITHUB_TOKEN) {
    this.repoUrl = repoUrl.trim();
    this.token = token;
    this.parseRepoUrl();
  }

  private parseRepoUrl(): void {
    let clean = this.repoUrl.replace(/^https?:\/\/github\.com\//i, '').replace(/\.git$/i, '');
    clean = clean.replace(/^\/+|\/+$/g, '');

    const parts = clean.split('/');
    if (parts.length < 2 || !parts[0] || !parts[1]) {
      throw new Error(
        `Invalid GitHub repository URL: '${this.repoUrl}'. Expected format: 'https://github.com/owner/repo' or 'owner/repo'.`
      );
    }

    this.owner = parts[0];
    this.repo = parts[1];
  }

  private getHeaders(): Record<string, string> {
    const headers: Record<string, string> = {
      Accept: 'application/vnd.github.v3+json',
      'User-Agent': 'Cortex-RAG-Bot/1.0',
    };
    if (this.token) {
      headers['Authorization'] = `token ${this.token}`;
    }
    return headers;
  }

  private async fetchGitHubApi(endpoint: string): Promise<any> {
    const url = `https://api.github.com/repos/${this.owner}/${this.repo}/${endpoint.replace(/^\//, '')}`;
    const response = await fetch(url, { headers: this.getHeaders() });

    if (response.status === 404) {
      return null;
    }

    if (response.status === 403) {
      const remaining = response.headers.get('x-ratelimit-remaining');
      if (remaining === '0') {
        throw new Error(
          'GitHub API rate limit exceeded. Please wait a while or configure a GITHUB_TOKEN in your environment.'
        );
      }
      throw new Error(`GitHub API permission denied (403) for repository '${this.owner}/${this.repo}'.`);
    }

    if (!response.ok) {
      throw new Error(
        `GitHub API error (${response.status} ${response.statusText}) for repository '${this.owner}/${this.repo}'.`
      );
    }

    return response.json();
  }

  private async fetchFileContent(downloadUrl: string): Promise<string> {
    const response = await fetch(downloadUrl, { headers: this.getHeaders() });
    if (!response.ok) {
      throw new Error(`Failed to fetch file content from ${downloadUrl}`);
    }
    return response.text();
  }

  private async fetchDirectoryRecursive(dirPath: string, maxDepth: number = 3): Promise<ExtractedDocument[]> {
    if (maxDepth <= 0) return [];
    
    const items: GitHubFileItem[] | null = await this.fetchGitHubApi(`contents/${dirPath}`);
    if (!items || !Array.isArray(items)) return [];

    const documents: ExtractedDocument[] = [];

    for (const item of items) {
      if (item.type === 'file') {
        const isDocFile = /\.(md|markdown|txt|rst|adoc|html|json)$/i.test(item.name);
        if (isDocFile && item.download_url) {
          try {
            const content = await this.fetchFileContent(item.download_url);
            if (content.trim()) {
              documents.push({
                text: content.trim(),
                sourceName: `${this.owner}/${this.repo}/${item.path}`,
                metadata: {
                  repo: `${this.owner}/${this.repo}`,
                  path: item.path,
                  url: item.download_url,
                },
              });
            }
          } catch (err) {
            console.warn(`Failed to fetch doc file '${item.path}':`, err);
          }
        }
      } else if (item.type === 'dir') {
        const subDocs = await this.fetchDirectoryRecursive(item.path, maxDepth - 1);
        documents.push(...subDocs);
      }
    }

    return documents;
  }

  async extract(): Promise<ExtractedDocument[]> {
    const documents: ExtractedDocument[] = [];

    // 1. Fetch README
    try {
      const readmeData = await this.fetchGitHubApi('readme');
      if (readmeData && readmeData.download_url) {
        const readmeContent = await this.fetchFileContent(readmeData.download_url);
        if (readmeContent.trim()) {
          documents.push({
            text: readmeContent.trim(),
            sourceName: `${this.owner}/${this.repo}/${readmeData.name || 'README.md'}`,
            metadata: {
              repo: `${this.owner}/${this.repo}`,
              path: readmeData.path || 'README.md',
              url: readmeData.html_url || readmeData.download_url,
            },
          });
        }
      }
    } catch (err: any) {
      console.warn(`Could not fetch README for ${this.owner}/${this.repo}:`, err.message);
    }

    // 2. Fetch docs/ directory if it exists
    let docsFoundCount = 0;
    try {
      const docsFiles = await this.fetchDirectoryRecursive('docs');
      documents.push(...docsFiles);
      docsFoundCount = docsFiles.length;
    } catch (err: any) {
      console.warn(`Could not fetch docs/ for ${this.owner}/${this.repo}:`, err.message);
    }

    // 3. Fallback: If no files were found under 'docs/', check common alternatives ('doc/', 'documentation/')
    // This allows repositories that use non-standard documentation folder names to still be ingested properly.
    if (docsFoundCount === 0) {
      for (const alternativeDir of ['doc', 'documentation']) {
        try {
          const altDocs = await this.fetchDirectoryRecursive(alternativeDir);
          if (altDocs.length > 0) {
            documents.push(...altDocs);
            break; // Stop after finding the first valid documentation directory
          }
        } catch (_) {}
      }
    }

    if (documents.length === 0) {
      throw new Error(
        `Repository '${this.owner}/${this.repo}' contains neither a README file nor a 'docs/' folder with documentation. Ingestion aborted.`
      );
    }

    return documents;
  }
}
