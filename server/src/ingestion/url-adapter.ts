import * as cheerio from 'cheerio';
import { ExtractedDocument, IngestionSource } from './types.js';

export class UrlAdapter implements IngestionSource {
  private url: string;
  private timeoutMs: number;

  constructor(url: string, timeoutMs: number = 15000) {
    this.url = url.trim();
    this.timeoutMs = timeoutMs;
  }

  async extract(): Promise<ExtractedDocument[]> {
    if (!this.url) {
      throw new Error('A valid URL is required.');
    }

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(this.url);
      if (!['http:', 'https:'].includes(parsedUrl.protocol)) {
        throw new Error('URL must use http or https protocol.');
      }
    } catch (err: any) {
      throw new Error(`Invalid URL format '${this.url}': ${err.message}`);
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    let response: Response;
    try {
      response = await fetch(this.url, {
        signal: controller.signal,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 Cortex-RAG-Bot/1.0',
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        },
      });
    } catch (err: any) {
      clearTimeout(timer);
      if (err.name === 'AbortError') {
        throw new Error(
          `Request to '${this.url}' timed out after ${this.timeoutMs / 1000}s.`
        );
      }
      throw new Error(
        `Failed to reach URL '${this.url}': ${err.message || err}`
      );
    } finally {
      clearTimeout(timer);
    }

    if (!response.ok) {
      throw new Error(
        `Failed to fetch URL '${this.url}': Received HTTP ${response.status} (${response.statusText}).`
      );
    }

    const contentType = response.headers.get('content-type') || '';
    const rawHtml = await response.text();

    if (!rawHtml || rawHtml.trim().length === 0) {
      throw new Error(`The URL '${this.url}' returned an empty response.`);
    }

    // If it's pure text or markdown, return directly
    if (
      contentType.includes('text/plain') ||
      contentType.includes('text/markdown')
    ) {
      return [
        {
          text: rawHtml.trim(),
          sourceName: this.url,
          metadata: { url: this.url, contentType },
        },
      ];
    }

    // Parse with Cheerio
    const $ = cheerio.load(rawHtml);

    // Remove boilerplate, ads, scripts, navigation, footers, style, svg
    $(
      'script, style, noscript, nav, footer, header, svg, iframe, form, button, link, aside, .cookie-banner, .nav, .footer, .header, .sidebar, .ad, .ads, [role="banner"], [role="navigation"], [role="complementary"]'
    ).remove();

    // Extract title
    const pageTitle = $('title').text().trim() || $('h1').first().text().trim() || parsedUrl.hostname;

    // Prefer main article or main content area if available
    let contentContainer = $('article, main, #main-content, #content, .content, .main, body').first();
    if (!contentContainer.length) {
      contentContainer = $('body');
    }

    // Extract paragraphs and headings in order
    const extractedParagraphs: string[] = [];

    contentContainer.find('h1, h2, h3, h4, h5, h6, p, li, blockquote, pre, code, td, th').each((_, el) => {
      const text = $(el).text().replace(/\s+/g, ' ').trim();
      if (text.length > 20 || $(el).is('h1, h2, h3, h4, h5, h6')) {
        extractedParagraphs.push(text);
      }
    });

    let cleanedText = extractedParagraphs.join('\n\n').trim();

    // Fallback if structured selectors extracted nothing
    if (!cleanedText) {
      cleanedText = contentContainer.text().replace(/\s+/g, ' ').trim();
    }

    if (!cleanedText || cleanedText.length < 50) {
      throw new Error(
        `Failed to extract sufficient readable content from '${this.url}'. The page might require JavaScript to render or has blocked content extraction.`
      );
    }

    const fullDocument = `# ${pageTitle}\n\nSource: ${this.url}\n\n${cleanedText}`;

    return [
      {
        text: fullDocument,
        sourceName: `${pageTitle} (${parsedUrl.hostname})`,
        metadata: {
          url: this.url,
          title: pageTitle,
          domain: parsedUrl.hostname,
        },
      },
    ];
  }
}
