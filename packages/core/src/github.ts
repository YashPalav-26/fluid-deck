/** Pure GitHub URL and capture-copy helpers; no DOM, no network, never throws. */

export type GitHubUrlKind = "repo" | "skill" | "tree" | "blob" | "detail";

export interface GitHubUrlInfo {
  owner: string;
  repo: string;
  fullName: string;
  kind: GitHubUrlKind;
  targetName?: string;
  path?: string;
}

export interface GitHubTitleSignals {
  description?: string;
  pageTitle?: string;
  heading?: string;
  topics?: readonly string[];
}

const ALLOWED_HOSTS = new Set(["github.com", "www.github.com"]);

const RESERVED_ROUTES = new Set([
  "explore",
  "topics",
  "trending",
  "orgs",
  "marketplace",
  "features",
  "pricing",
  "settings",
  "notifications",
  "issues",
  "pulls",
  "login",
  "signup",
  "sponsors",
  "search",
  "about",
  "contact",
  "enterprise",
  "collections",
  "events",
  "apps",
  "blog",
  "readme",
  "releases",
  "security",
  "site",
  "new",
  "dashboard",
  "watching",
  "stars",
  "teams",
  "sessions",
  "logout",
  "customer-stories",
]);

const DETAIL_ROUTES = new Set([
  "issues",
  "pull",
  "discussions",
  "releases",
  "commit",
  "actions",
  "wiki",
]);

const MAX_TITLE_LENGTH = 120;
const BOUNDARY_SUFFIX = "development by creating an account on github";

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function safeDecode(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

function stripGitHubSuffix(text: string): string {
  const marker = " · github";
  let result = text;
  for (;;) {
    const index = result.toLowerCase().indexOf(marker);
    if (index < 0) break;
    result = result.slice(0, index) + result.slice(index + marker.length);
  }
  return result;
}

function trimSeparators(text: string): string {
  return text
    .replace(/\s+/g, " ")
    .replace(/[\s\-–—|·:,;]+$/u, "")
    .trim();
}

/** Repo/skill info for the supported card kinds; detail pages keep their own title. */
export function isGitHubRepoLike(info: GitHubUrlInfo | null): info is GitHubUrlInfo {
  return (
    info !== null &&
    (info.kind === "repo" || info.kind === "tree" || info.kind === "blob" || info.kind === "skill")
  );
}

/** Never throws; non-GitHub URLs, spoofed hosts and profiles return null. */
export function parseGitHubUrl(rawUrl: string): GitHubUrlInfo | null {
  if (typeof rawUrl !== "string") return null;
  const trimmed = rawUrl.trim();
  if (trimmed === "") return null;

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (url.username !== "" || url.password !== "") return null;
  if (url.port !== "") return null;

  const hostname = url.hostname.toLowerCase();
  if (!ALLOWED_HOSTS.has(hostname)) return null;

  const segments = url.pathname.split("/").filter((segment) => segment !== "");
  if (segments.length < 2) return null;

  const owner = safeDecode(segments[0]!);
  let repo = safeDecode(segments[1]!);
  if (repo.toLowerCase().endsWith(".git")) repo = repo.slice(0, -4);
  if (owner === "" || repo === "") return null;
  if (RESERVED_ROUTES.has(owner.toLowerCase())) return null;

  const rest = segments.slice(2).map(safeDecode);
  const lowerRest = rest.map((segment) => segment.toLowerCase());
  const normalizedPath = `/${[owner, repo, ...rest].join("/")}`;
  const lowerPath = normalizedPath.toLowerCase();
  const fullName = `${owner}/${repo}`;

  const pickTarget = (parts: readonly string[]): string | undefined => {
    let index = parts.length - 1;
    if (index < 0) return undefined;
    const last = parts[index]!.toLowerCase();
    if ((last === "skill.md" || last === "readme.md") && index > 0) index -= 1;
    const value = parts[index]!.trim();
    return value === "" ? undefined : value;
  };

  if (rest.length > 0 && DETAIL_ROUTES.has(lowerRest[0]!)) {
    return { owner, repo, fullName, kind: "detail", path: normalizedPath };
  }

  const isSkill =
    lowerPath.includes("/.claude/") ||
    lowerPath.includes("/.agents/") ||
    lowerPath.includes("/agent-skills/") ||
    lowerPath.includes("/skills/") ||
    lowerPath.includes("/skill.md");
  if (isSkill) {
    const targetName = pickTarget(rest.length > 0 ? rest : [repo]);
    return {
      owner,
      repo,
      fullName,
      kind: "skill",
      ...(targetName === undefined ? {} : { targetName }),
      path: normalizedPath,
    };
  }

  if (rest.length > 0 && (lowerRest[0] === "tree" || lowerRest[0] === "blob")) {
    const targetName = pickTarget(rest.slice(1));
    return {
      owner,
      repo,
      fullName,
      kind: lowerRest[0] === "tree" ? "tree" : "blob",
      ...(targetName === undefined ? {} : { targetName }),
      path: normalizedPath,
    };
  }

  return { owner, repo, fullName, kind: "repo", path: normalizedPath };
}

/** Drops GitHub's boilerplate footer and title suffixes; keeps the human summary. */
export function cleanGitHubDescription(raw: string): string {
  if (typeof raw !== "string") return "";
  let text = raw.replace(/\s+/g, " ").trim();
  if (text === "") return "";

  const lower = text.toLowerCase();
  const marker = lower.indexOf("- contribute to ");
  if (marker >= 0 && lower.slice(marker).includes(BOUNDARY_SUFFIX)) {
    text = text.slice(0, marker);
  }
  text = stripGitHubSuffix(text);
  return trimSeparators(text);
}

/** Strips anchored repo prefixes GitHub adds to titles and descriptions; compare is case-insensitive. */
export function cleanGitHubPageTitle(raw: string, info: GitHubUrlInfo): string {
  if (typeof raw !== "string") return "";
  const stripped = stripGitHubRepoPrefix(raw, info);
  if (stripped === "") return "";
  return trimSeparators(stripGitHubSuffix(stripped));
}

/** True when a description repeats the title, so cards can hide the second line. */
export function isDuplicateGitHubText(title: string, description: string): boolean {
  const left = title.replace(/\s+/g, " ").trim().toLowerCase();
  const right = description.replace(/\s+/g, " ").trim().toLowerCase();
  if (left === "" || right === "") return false;
  if (left === right) return true;
  if (!right.startsWith(left)) return false;
  return /^[:|–—·-]/.test(right.slice(left.length).trimStart());
}

export interface GitHubDisplayMetadata {
  title: string;
  description: string;
  showDescription: boolean;
}

/** Display-only cleanup from stored title/description; never writes back to the record. */
export function resolveGitHubDisplayMetadata(
  info: GitHubUrlInfo,
  input: { title?: string; description?: string } = {},
): GitHubDisplayMetadata {
  const cleanedTitle = cleanGitHubPageTitle(input.title ?? "", info);
  const title = cleanedTitle !== "" ? cleanedTitle : info.fullName;
  const description = cleanGitHubPageTitle(cleanGitHubDescription(input.description ?? ""), info);
  return {
    title,
    description,
    showDescription: description !== "" && !isDuplicateGitHubText(title, description),
  };
}

function truncateTitle(text: string): string {
  if (text.length <= MAX_TITLE_LENGTH) return text;
  const cut = text.slice(0, MAX_TITLE_LENGTH);
  const boundary = cut.lastIndexOf(" ");
  return (boundary > 0 ? cut.slice(0, boundary) : cut).trim();
}

function humanizeName(raw: string): string {
  const words = raw
    .replace(/[_+]+/g, "-")
    .split("-")
    .map((word) => word.trim())
    .filter((word) => word !== "");
  if (words.length === 0) return "";
  return words.map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(" ");
}

function normalizeName(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "");
}

function matchesRepoLabel(label: string, info: GitHubUrlInfo): boolean {
  const target = normalizeName(label);
  if (target === "") return false;
  return (
    target === normalizeName(info.repo) ||
    target === normalizeName(humanizeName(info.repo)) ||
    target === normalizeName(info.fullName)
  );
}

/** Strips anchored repo labels only, so mid-sentence mentions stay part of the title. */
function stripGitHubRepoPrefix(raw: string, info: GitHubUrlInfo): string {
  let text = raw.replace(/\s+/g, " ").trim();
  if (text === "") return "";
  const full = escapeRegExp(info.fullName);
  const patterns = [
    new RegExp(`^github\\s*[-–—|:]\\s*${full}\\s*(?:[:|–—-]\\s*)?`, "i"),
    new RegExp(`^${full}\\s*[:|–—-]\\s*`, "i"),
  ];
  // Three passes cover owner/repo:, a repeated repo label, and a duplicated prefix.
  for (let pass = 0; pass < 3; pass += 1) {
    let stripped = false;
    for (const pattern of patterns) {
      const match = pattern.exec(text);
      if (match === null) continue;
      text = text.slice(match[0].length).trim();
      stripped = true;
      break;
    }
    if (stripped) {
      if (text === "") return "";
      continue;
    }
    const separator = /[:|]\s*|\s+[-–—]\s+/.exec(text);
    if (separator !== null && separator.index > 0) {
      const label = text.slice(0, separator.index).trim();
      if (matchesRepoLabel(label, info)) {
        const rest = text.slice(separator.index + separator[0].length).trim();
        if (rest !== "") {
          text = rest;
          continue;
        }
      }
    }
    break;
  }
  return text;
}

function isMeaningfulGitHubTitle(title: string, info: GitHubUrlInfo): boolean {
  const value = title.trim().toLowerCase();
  if (value === "" || value === "github") return false;
  if (value === info.fullName.toLowerCase() || value === info.repo.toLowerCase()) return false;
  return true;
}

/** Picks a scannable title: repo description, then skill/heading, page title, and full name. */
export function suggestGitHubTitle(info: GitHubUrlInfo, signals: GitHubTitleSignals = {}): string {
  const pageTitle = cleanGitHubPageTitle(signals.pageTitle ?? "", info);

  if (info.kind === "detail") {
    const heading =
      typeof signals.heading === "string" ? cleanGitHubPageTitle(signals.heading, info) : "";
    if (heading !== "") return heading;
    if (pageTitle !== "") return pageTitle;
    return info.fullName;
  }

  const description = cleanGitHubPageTitle(cleanGitHubDescription(signals.description ?? ""), info);
  if (description !== "" && description.toLowerCase() !== info.fullName.toLowerCase()) {
    return truncateTitle(description);
  }

  if (info.kind === "skill") {
    const rawHeading =
      typeof signals.heading === "string" ? cleanGitHubPageTitle(signals.heading, info) : "";
    const heading =
      rawHeading !== "" && rawHeading.toLowerCase() !== info.fullName.toLowerCase()
        ? rawHeading
        : "";
    const name = heading !== "" ? heading : humanizeName(info.targetName ?? "");
    if (name !== "") return truncateTitle(`${name} - ${info.repo}`);
  }

  if (isMeaningfulGitHubTitle(pageTitle, info)) return truncateTitle(pageTitle);
  return info.fullName;
}
