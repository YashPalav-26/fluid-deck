/**
 * Rule-based resource type detection.
 *
 * Pure and deterministic: no DOM, no network, no clock. Every rule is a string
 * match on the URL or on metadata the extension already extracted, and the
 * first match wins. The returned `reason` is machine-readable so a caller can
 * record why a type was chosen and a test can assert it.
 *
 * Priority is deliberate: URL shape is the strongest signal because it needs
 * nothing but the URL (the manual add dialog has no page to read), and a known
 * host beats a generic `og:type` — a GitHub repo with `og:type: website` is
 * still a GitHub repo. Within URL shape, known hosts come before generic
 * extension, subdomain and path rules so `github.com/org/repo.png` stays a
 * GitHub repository instead of becoming an image.
 *
 * The vocabulary is the shared `RESOURCE_TYPES` enum. A URL that matches no
 * rule falls through to `other`; the classifier never invents a type.
 */
import type { ResourceType } from "./constants.ts";

export interface TypeSignals {
  /** The page URL. Required: every rule starts from it. */
  url: string;
  /** `og:type`, when the page declared one. */
  ogType?: string;
  /** `twitter:card`, when the page declared one. */
  twitterCard?: string;
  /** `og:site_name`, when the page declared one. */
  siteName?: string;
  /** True when Readability extracted readable prose from the page. */
  hasArticleText?: boolean;
  /** Response content type, when known (e.g. `application/pdf`). */
  contentType?: string;
}

export interface TypeDetectionResult {
  type: ResourceType;
  /** Machine-readable rule id, e.g. `url:github` or `fallback:other`. */
  reason: string;
}

// --- host groups -----------------------------------------------------------
// Adding a site is one line in the matching group below.

/** Code hosts. A GitHub skill path is `skill`; the rest of GitHub is `github`. */
const GITHUB_HOSTS = ["github.com", "gist.github.com"];
const REPO_HOSTS = [
  "gitlab.com",
  "bitbucket.org",
  "codeberg.org",
  "sourcehut.org",
  "gitea.com",
  "sr.ht",
];

const PACKAGE_REGISTRY_HOSTS = [
  "npmjs.com",
  "npm.im",
  "pypi.org",
  "crates.io",
  "rubygems.org",
  "packagist.org",
  "nuget.org",
  "pkg.go.dev",
];

const VIDEO_HOSTS = ["youtube.com", "youtu.be", "vimeo.com", "twitch.tv", "loom.com"];

const PODCAST_HOSTS = [
  "spotify.com",
  "podcasts.apple.com",
  "overcast.fm",
  "pocketcasts.com",
  "anchor.fm",
  "buzzsprout.com",
];

const DESIGN_HOSTS = [
  "figma.com",
  "dribbble.com",
  "behance.net",
  "codepen.io",
  "framer.com",
  "canva.com",
  "sketch.com",
];

/** AI chat surfaces. A conversation is a `chat`, not an article. */
const CHAT_HOSTS = [
  "chatgpt.com",
  "chat.openai.com",
  "claude.ai",
  "gemini.google.com",
  "grok.com",
  "chat.deepseek.com",
  "perplexity.ai",
  "poe.com",
  "copilot.microsoft.com",
  "chat.mistral.ai",
];

/** Model hubs and model cards. */
const MODEL_HOSTS = [
  "huggingface.co",
  "ollama.com",
  "civitai.com",
  "replicate.com",
  "modelscope.cn",
];

/** Web apps and developer tools. */
const TOOL_HOSTS = [
  "notion.so",
  "notion.site",
  "vercel.com",
  "netlify.com",
  "supabase.com",
  "linear.app",
  "airtable.com",
  "zapier.com",
  "n8n.io",
  "replit.com",
  "codesandbox.io",
  "stackblitz.com",
  "excalidraw.com",
  "miro.com",
  "v0.dev",
  "bolt.new",
  "lovable.dev",
  "cursor.com",
  "windsurf.com",
];

/** Forums and Q&A. */
const FORUM_HOSTS = [
  "stackoverflow.com",
  "stackexchange.com",
  "reddit.com",
  "news.ycombinator.com",
  "discourse.org",
  "dev.to",
  "lobste.rs",
];

/** Social networks and feeds. */
const SOCIAL_HOSTS = [
  "twitter.com",
  "x.com",
  "bsky.app",
  "mastodon.social",
  "threads.net",
  "linkedin.com",
  "instagram.com",
  "facebook.com",
  "tiktok.com",
];

/** Learning platforms. */
const COURSE_HOSTS = [
  "coursera.org",
  "udemy.com",
  "edx.org",
  "khanacademy.org",
  "pluralsight.com",
  "skillshare.com",
  "freecodecamp.org",
];

/** Academic and paper hosts. */
const PAPER_HOSTS = [
  "arxiv.org",
  "doi.org",
  "pubmed.ncbi.nlm.nih.gov",
  "scholar.google.com",
  "semanticscholar.org",
  "researchgate.net",
  "acm.org",
  "ieee.org",
  "springer.com",
  "sciencedirect.com",
];

/** Documentation hosts. */
const DOCS_HOSTS = [
  "developer.mozilla.org",
  "devdocs.io",
  "readthedocs.io",
  "readthedocs.org",
  "gitbook.io",
  "docusaurus.io",
];

/** Blogging platforms. */
const BLOG_HOSTS = ["medium.com", "dev.to", "hashnode.dev", "substack.com", "ghost.io"];

// --- generic URL shape rules ------------------------------------------------

const VIDEO_EXTENSIONS = [".mp4", ".webm", ".mov", ".mkv", ".m4v", ".m3u8"];
const PODCAST_EXTENSIONS = [".mp3", ".wav", ".m4a", ".ogg", ".flac", ".aac"];
const DESIGN_EXTENSIONS = [
  ".fig",
  ".sketch",
  ".psd",
  ".xcf",
  ".ai",
  ".eps",
  ".svg",
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".webp",
  ".avif",
];

/** `og:site_name` tokens, matched case-insensitively. First hit wins. */
const SITE_NAME_RULES: ReadonlyArray<{ type: ResourceType; tokens: readonly string[] }> = [
  { type: "github", tokens: ["github"] },
  { type: "video", tokens: ["youtube", "vimeo", "twitch", "loom"] },
  {
    type: "chat",
    tokens: ["chatgpt", "claude", "gemini", "perplexity", "deepseek", "grok"],
  },
  { type: "model", tokens: ["hugging face", "huggingface", "ollama", "replicate"] },
  { type: "design", tokens: ["figma", "dribbble", "behance", "codepen", "canva", "framer"] },
  { type: "npm", tokens: ["npm"] },
  { type: "blog", tokens: ["medium", "substack", "hashnode", "ghost"] },
  { type: "forum", tokens: ["stack overflow", "stackoverflow", "reddit", "hacker news"] },
  { type: "paper", tokens: ["arxiv", "pubmed", "semantic scholar"] },
  { type: "course", tokens: ["coursera", "udemy", "khan academy", "edx"] },
  { type: "article", tokens: ["wikipedia"] },
];

function hostMatches(hostname: string, host: string): boolean {
  return hostname === host || hostname.endsWith(`.${host}`);
}

function anyHost(hostname: string, hosts: readonly string[]): boolean {
  return hosts.some((host) => hostMatches(hostname, host));
}

function parseUrl(url: string): URL | null {
  try {
    return new URL(url);
  } catch {
    return null;
  }
}

/** Pathname contains one of the given segments, e.g. `/docs/`. */
function pathHas(pathname: string, segments: readonly string[]): boolean {
  const lower = pathname.toLowerCase();
  return segments.some((segment) => lower.includes(segment));
}

/** Pathname ends with one of the given file extensions. */
function pathEndsWith(lowerPathname: string, extensions: readonly string[]): boolean {
  return extensions.some((extension) => lowerPathname.endsWith(extension));
}

function lower(value: string | undefined): string {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

/** A path that looks like an agent skill (SKILL.md, skills/, .claude/, .agents/). */
function isSkillPath(pathname: string): boolean {
  const lowerPath = pathname.toLowerCase();
  return (
    lowerPath.includes("/skills/") ||
    lowerPath.includes("/.claude/") ||
    lowerPath.includes("/.agents/") ||
    lowerPath.includes("/agent-skills/") ||
    lowerPath.endsWith("/skill.md") ||
    lowerPath.includes("/skill.md")
  );
}

/**
 * Classifies a resource from its URL and optional page metadata.
 * Never throws: an unparseable URL simply falls through to `other`.
 */
export function detectResourceType(signals: TypeSignals): TypeDetectionResult {
  const parsed = parseUrl(signals.url);
  const hostname = parsed?.hostname.toLowerCase() ?? "";
  const pathname = parsed?.pathname ?? "";
  const lowerPath = pathname.toLowerCase();

  // 1. URL shape — strongest, works without a DOM or a fetch.
  if (hostname !== "") {
    // 1a. Known hosts, most specific category first.
    // GitHub: a skill repo/path is a skill; everything else on GitHub is github.
    if (anyHost(hostname, GITHUB_HOSTS)) {
      if (isSkillPath(pathname)) return { type: "skill", reason: "url:github-skill" };
      return { type: "github", reason: "url:github" };
    }

    // Other code forges.
    if (anyHost(hostname, REPO_HOSTS)) return { type: "repo", reason: "url:repo-host" };

    // Package registries.
    if (anyHost(hostname, PACKAGE_REGISTRY_HOSTS)) {
      return { type: "npm", reason: "url:package-registry" };
    }

    // PDFs by path.
    if (lowerPath.endsWith(".pdf")) return { type: "pdf", reason: "url:pdf" };

    // AI chat surfaces.
    if (anyHost(hostname, CHAT_HOSTS)) return { type: "chat", reason: "url:chat-host" };

    // Model hubs.
    if (anyHost(hostname, MODEL_HOSTS)) return { type: "model", reason: "url:model-host" };

    // Video.
    if (anyHost(hostname, VIDEO_HOSTS)) return { type: "video", reason: "url:video" };

    // Podcasts.
    if (anyHost(hostname, PODCAST_HOSTS)) return { type: "podcast", reason: "url:podcast-host" };

    // Design.
    if (anyHost(hostname, DESIGN_HOSTS)) return { type: "design", reason: "url:design" };

    // Web apps and developer tools.
    if (anyHost(hostname, TOOL_HOSTS)) return { type: "tool", reason: "url:tool-host" };

    // Forums and Q&A.
    if (anyHost(hostname, FORUM_HOSTS)) return { type: "forum", reason: "url:forum-host" };

    // Social.
    if (anyHost(hostname, SOCIAL_HOSTS)) return { type: "social", reason: "url:social-host" };

    // Courses.
    if (anyHost(hostname, COURSE_HOSTS)) return { type: "course", reason: "url:course-host" };

    // Papers.
    if (anyHost(hostname, PAPER_HOSTS)) return { type: "paper", reason: "url:paper-host" };

    // Documentation hosts and `docs.*` subdomains.
    if (anyHost(hostname, DOCS_HOSTS) || hostname.startsWith("docs.")) {
      return { type: "docs", reason: "url:docs-host" };
    }

    // Blogging platforms.
    if (anyHost(hostname, BLOG_HOSTS) || hostname.endsWith(".substack.com")) {
      return { type: "blog", reason: "url:blog-host" };
    }

    // 1b. Generic URL shape on any host: media extensions, subdomains, paths.
    if (pathEndsWith(lowerPath, VIDEO_EXTENSIONS)) {
      return { type: "video", reason: "url:video-file" };
    }
    if (pathEndsWith(lowerPath, PODCAST_EXTENSIONS)) {
      return { type: "podcast", reason: "url:audio-file" };
    }
    if (pathEndsWith(lowerPath, DESIGN_EXTENSIONS)) {
      return { type: "design", reason: "url:design-file" };
    }

    if (hostname.startsWith("chat.")) return { type: "chat", reason: "url:chat-host" };
    if (hostname.startsWith("blog.")) return { type: "blog", reason: "url:blog-host" };
    if (hostname.startsWith("api.")) return { type: "api", reason: "url:api-host" };

    // Skill paths on any host (a skill hosted outside GitHub).
    if (isSkillPath(pathname)) return { type: "skill", reason: "url:skill-path" };

    // API, docs, blog and paper paths on any host.
    if (pathHas(pathname, ["/api/", "/v1/", "/v2/"])) {
      return { type: "api", reason: "url:api-path" };
    }
    if (pathHas(pathname, ["/docs/", "/documentation/", "/reference/"])) {
      return { type: "docs", reason: "url:docs-path" };
    }
    if (pathHas(pathname, ["/blog/", "/posts/", "/articles/"])) {
      return { type: "blog", reason: "url:blog-path" };
    }
    if (pathHas(pathname, ["/paper/", "/papers/", "/abs/", "/pdf/"])) {
      return { type: "paper", reason: "url:paper-path" };
    }
  }

  // A declared PDF content type is as strong as a `.pdf` path.
  if (signals.contentType?.toLowerCase().includes("application/pdf") === true) {
    return { type: "pdf", reason: "url:pdf" };
  }

  // 2. Page metadata and reader signals (extension capture path).
  const ogType = lower(signals.ogType);
  if (ogType.startsWith("article") || ogType.startsWith("blog")) {
    return { type: "article", reason: "meta:og-type" };
  }
  if (ogType.startsWith("video") || lower(signals.twitterCard) === "player") {
    return { type: "video", reason: "meta:video" };
  }
  if (ogType.startsWith("profile")) {
    return { type: "social", reason: "meta:og-profile" };
  }

  const siteName = lower(signals.siteName);
  if (siteName !== "") {
    for (const rule of SITE_NAME_RULES) {
      if (rule.tokens.some((token) => siteName.includes(token))) {
        return { type: rule.type, reason: "meta:site-name" };
      }
    }
  }

  if (signals.hasArticleText === true) {
    return { type: "article", reason: "reader:article-text" };
  }

  // 3. Fallback. `og:type: website` is intentionally ignored: it is the default
  // most sites ship and carries no information, so it falls through cleanly.
  return { type: "other", reason: "fallback:other" };
}
