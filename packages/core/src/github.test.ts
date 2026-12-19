import { describe, expect, it } from "vitest";
import {
  cleanGitHubDescription,
  cleanGitHubPageTitle,
  isDuplicateGitHubText,
  isGitHubRepoLike,
  parseGitHubUrl,
  resolveGitHubDisplayMetadata,
  suggestGitHubTitle,
  type GitHubUrlInfo,
} from "./github.ts";

describe("parseGitHubUrl", () => {
  it("classifies a root repo URL", () => {
    expect(parseGitHubUrl("https://github.com/lxgw/LxgwWenKai")).toEqual({
      owner: "lxgw",
      repo: "LxgwWenKai",
      fullName: "lxgw/LxgwWenKai",
      kind: "repo",
      path: "/lxgw/LxgwWenKai",
    });
  });

  it("strips .git, accepts www, and ignores query and hash", () => {
    const info = parseGitHubUrl("https://www.github.com/owner/repo.git?tab=readme#top");
    expect(info).toMatchObject({
      owner: "owner",
      repo: "repo",
      fullName: "owner/repo",
      kind: "repo",
    });
    expect(isGitHubRepoLike(info)).toBe(true);
  });

  it.each([
    ["explore", "https://github.com/explore"],
    ["topics", "https://github.com/topics/ai"],
    ["trending", "https://github.com/trending/typescript"],
    ["orgs", "https://github.com/orgs/vercel"],
    ["marketplace", "https://github.com/marketplace/actions/checkout"],
    ["settings", "https://github.com/settings/profile"],
    ["notifications", "https://github.com/notifications"],
    ["issues", "https://github.com/issues"],
    ["pulls", "https://github.com/pulls"],
    ["login", "https://github.com/login"],
    ["signup", "https://github.com/signup"],
    ["sponsors", "https://github.com/sponsors/foo"],
    ["search", "https://github.com/search?q=x"],
    ["collections", "https://github.com/collections"],
    ["customer-stories", "https://github.com/customer-stories"],
  ])("rejects the reserved route %s", (_name, url) => {
    expect(parseGitHubUrl(url)).toBeNull();
  });

  it("rejects a bare profile and non-GitHub hosts", () => {
    expect(parseGitHubUrl("https://github.com/lxgw")).toBeNull();
    expect(parseGitHubUrl("https://gist.github.com/owner/abc")).toBeNull();
    expect(parseGitHubUrl("https://gitlab.com/owner/repo")).toBeNull();
  });

  it("rejects spoofed hosts, credentials, and ports", () => {
    for (const url of [
      "https://github.com.evil.com/owner/repo",
      "https://notgithub.com/owner/repo",
      "https://user:pass@github.com/owner/repo",
      "https://user@github.com/owner/repo",
      "https://github.com:8443/owner/repo",
    ]) {
      expect(parseGitHubUrl(url)).toBeNull();
    }
  });

  it("classifies skill paths with precedence over tree/blob", () => {
    expect(
      parseGitHubUrl("https://github.com/anthropics/skills/tree/main/.claude/skills/pdf"),
    ).toMatchObject({
      owner: "anthropics",
      repo: "skills",
      fullName: "anthropics/skills",
      kind: "skill",
      targetName: "pdf",
    });
    expect(
      parseGitHubUrl("https://github.com/org/repo/blob/main/agent-skills/SKILL.md"),
    ).toMatchObject({ kind: "skill", targetName: "agent-skills" });
    expect(parseGitHubUrl("https://github.com/org/repo/tree/main/skills/my-skill")).toMatchObject({
      kind: "skill",
      targetName: "my-skill",
    });
  });

  it("classifies tree and blob paths with a readable target name", () => {
    expect(parseGitHubUrl("https://github.com/org/repo/tree/main/src/components")).toMatchObject({
      kind: "tree",
      targetName: "components",
    });
    expect(parseGitHubUrl("https://github.com/org/repo/blob/main/docs/README.md")).toMatchObject({
      kind: "blob",
      targetName: "docs",
    });
    expect(parseGitHubUrl("https://github.com/org/repo/blob/main/src/index.ts")).toMatchObject({
      kind: "blob",
      targetName: "index.ts",
    });
  });

  it("returns detail for issues, PRs, releases and other detail routes", () => {
    expect(parseGitHubUrl("https://github.com/org/repo/issues/42")).toMatchObject({
      kind: "detail",
    });
    expect(parseGitHubUrl("https://github.com/org/repo/pull/7")).toMatchObject({ kind: "detail" });
    expect(parseGitHubUrl("https://github.com/org/repo/discussions/3")).toMatchObject({
      kind: "detail",
    });
    expect(parseGitHubUrl("https://github.com/org/repo/releases/tag/v1")).toMatchObject({
      kind: "detail",
    });
    expect(parseGitHubUrl("https://github.com/org/repo/commit/abc123")).toMatchObject({
      kind: "detail",
    });
  });

  it("gives detail precedence over skill markers", () => {
    expect(parseGitHubUrl("https://github.com/org/repo/issues/1/.claude/skills/x")).toMatchObject({
      kind: "detail",
    });
  });

  it.each([
    null,
    undefined,
    "",
    "   ",
    "not a url",
    "javascript:alert(1)",
    "https://",
    "https://github.com/",
  ])("never throws and returns null for %p", (value) => {
    expect(parseGitHubUrl(value as unknown as string)).toBeNull();
  });
});

describe("cleanGitHubDescription", () => {
  it("strips GitHub's boilerplate footer and suffix", () => {
    expect(
      cleanGitHubDescription(
        "Local-first bookmarks - Contribute to owner/repo development by creating an account on GitHub.",
      ),
    ).toBe("Local-first bookmarks");
    expect(cleanGitHubDescription("Fast tool · GitHub")).toBe("Fast tool");
  });

  it("collapses whitespace and trailing separators", () => {
    expect(cleanGitHubDescription("  A   tool  -  ")).toBe("A tool");
    expect(cleanGitHubDescription("")).toBe("");
  });
});

describe("cleanGitHubPageTitle", () => {
  const info: GitHubUrlInfo = {
    owner: "org",
    repo: "repo",
    fullName: "org/repo",
    kind: "repo",
  };

  it("strips the GitHub repo prefix and suffix", () => {
    expect(cleanGitHubPageTitle("GitHub - org/repo: Fast tool", info)).toBe("Fast tool");
    expect(cleanGitHubPageTitle("org/repo: Fast tool · GitHub", info)).toBe("Fast tool");
    expect(cleanGitHubPageTitle("org/repo", info)).toBe("org/repo");
  });

  it("strips mixed-case owner/repo prefixes from every title source", () => {
    const ecc: GitHubUrlInfo = {
      owner: "affaan-m",
      repo: "ecc",
      fullName: "affaan-m/ecc",
      kind: "repo",
    };
    expect(cleanGitHubPageTitle("affaan-m/ECC: The agent harness", ecc)).toBe("The agent harness");
    expect(cleanGitHubPageTitle("GitHub - AFFAAN-M/ecc: The agent harness", ecc)).toBe(
      "The agent harness",
    );
  });

  it("strips a repeated repo name after the owner/repo prefix", () => {
    const mimo: GitHubUrlInfo = {
      owner: "XiaomiMiMo",
      repo: "MiMo-Code",
      fullName: "XiaomiMiMo/MiMo-Code",
      kind: "repo",
    };
    expect(cleanGitHubPageTitle("XiaomiMiMo/MiMo-Code: MiMo Code: Fast coding agent", mimo)).toBe(
      "Fast coding agent",
    );
    expect(
      cleanGitHubPageTitle("GitHub - XiaomiMiMo/MiMo-Code: MiMo-Code - Fast coding agent", mimo),
    ).toBe("Fast coding agent");
  });

  it("leaves mid-sentence owner/repo mentions alone", () => {
    expect(
      cleanGitHubPageTitle("A review of affaan-m/ECC: The agent harness", {
        ...info,
        owner: "affaan-m",
        repo: "ecc",
        fullName: "affaan-m/ecc",
      }),
    ).toBe("A review of affaan-m/ECC: The agent harness");
  });
});

describe("suggestGitHubTitle", () => {
  const repo: GitHubUrlInfo = {
    owner: "org",
    repo: "repo",
    fullName: "org/repo",
    kind: "repo",
  };

  it("promotes the cleaned description", () => {
    expect(
      suggestGitHubTitle(repo, {
        description:
          "A local-first bookmark manager. - Contribute to org/repo development by creating an account on GitHub.",
      }),
    ).toBe("A local-first bookmark manager.");
  });

  it("truncates a long description at a word boundary", () => {
    const long = Array.from({ length: 40 }, () => "word").join(" ");
    const title = suggestGitHubTitle(repo, { description: long });
    expect(title.length).toBeLessThanOrEqual(120);
    expect(title.endsWith("word")).toBe(true);
    expect(long.startsWith(title)).toBe(true);
  });

  it("falls back to the page title and then owner/repo", () => {
    expect(suggestGitHubTitle(repo, { pageTitle: "GitHub - org/repo: Fast tool" })).toBe(
      "Fast tool",
    );
    expect(suggestGitHubTitle(repo, { pageTitle: "org/repo · GitHub" })).toBe("org/repo");
    expect(suggestGitHubTitle(repo)).toBe("org/repo");
  });

  it("builds a skill title from a heading or humanized target name", () => {
    const skill: GitHubUrlInfo = {
      owner: "org",
      repo: "skills",
      fullName: "org/skills",
      kind: "skill",
      targetName: "pdf-tools",
    };
    expect(suggestGitHubTitle(skill, { heading: "PDF Toolkit" })).toBe("PDF Toolkit - skills");
    expect(suggestGitHubTitle(skill)).toBe("Pdf Tools - skills");
    expect(suggestGitHubTitle(skill, { heading: "org/skills" })).toBe("Pdf Tools - skills");
  });

  it("keeps the specific page title for detail pages", () => {
    const detail: GitHubUrlInfo = {
      owner: "org",
      repo: "repo",
      fullName: "org/repo",
      kind: "detail",
    };
    expect(
      suggestGitHubTitle(detail, {
        pageTitle: "Crash on empty input · Issue #42 · org/repo",
        description: "Repo description should never win",
      }),
    ).toBe("Crash on empty input · Issue #42 · org/repo");
    expect(suggestGitHubTitle(detail, { heading: "Fix the crash" })).toBe("Fix the crash");
    expect(suggestGitHubTitle(detail)).toBe("org/repo");
  });

  it("cleans affaan-m/ECC from description and page title sources", () => {
    const ecc: GitHubUrlInfo = {
      owner: "affaan-m",
      repo: "ecc",
      fullName: "affaan-m/ecc",
      kind: "repo",
    };
    expect(suggestGitHubTitle(ecc, { description: "affaan-m/ECC: The agent harness" })).toBe(
      "The agent harness",
    );
    expect(suggestGitHubTitle(ecc, { pageTitle: "affaan-m/ECC: The agent harness" })).toBe(
      "The agent harness",
    );
    expect(suggestGitHubTitle(ecc, { pageTitle: "GitHub - affaan-m/ecc: The agent harness" })).toBe(
      "The agent harness",
    );
  });
});

describe("resolveGitHubDisplayMetadata", () => {
  const ecc: GitHubUrlInfo = {
    owner: "affaan-m",
    repo: "ecc",
    fullName: "affaan-m/ecc",
    kind: "repo",
  };
  const mimo: GitHubUrlInfo = {
    owner: "XiaomiMiMo",
    repo: "MiMo-Code",
    fullName: "XiaomiMiMo/MiMo-Code",
    kind: "repo",
  };

  it("cleans prefixed stored titles from the extension path", () => {
    expect(
      resolveGitHubDisplayMetadata(ecc, {
        title: "affaan-m/ECC: The agent harness",
        description: "Runs coding agents locally with a small config",
      }),
    ).toEqual({
      title: "The agent harness",
      description: "Runs coding agents locally with a small config",
      showDescription: true,
    });
    expect(
      resolveGitHubDisplayMetadata(mimo, {
        title: "XiaomiMiMo/MiMo-Code: MiMo Code: Fast coding agent",
        description: "",
      }).title,
    ).toBe("Fast coding agent");
  });

  it("honours a typed title and never writes back to the record", () => {
    const input = { title: "My own title", description: "My own title" };
    expect(resolveGitHubDisplayMetadata(ecc, input)).toEqual({
      title: "My own title",
      description: "My own title",
      showDescription: false,
    });
    expect(input).toEqual({ title: "My own title", description: "My own title" });
  });
});

describe("isDuplicateGitHubText", () => {
  it("detects equal and prefixed duplicates after trim and case-fold", () => {
    expect(isDuplicateGitHubText("Local-first bookmarks", "  local-first   BOOKMARKS ")).toBe(true);
    expect(isDuplicateGitHubText("Fast tool", "Fast tool - A local tool")).toBe(true);
    expect(isDuplicateGitHubText("Fast tool", "Fast tool: details")).toBe(true);
    expect(isDuplicateGitHubText("Fast tool", "Tools that are different")).toBe(false);
    expect(isDuplicateGitHubText("", "")).toBe(false);
  });

  it("strips a trailing ellipsis before comparing a truncated title", () => {
    expect(
      isDuplicateGitHubText(
        "A very long repository description that was cut off...",
        "A very long repository description that was cut off at the end",
      ),
    ).toBe(true);
    expect(
      isDuplicateGitHubText(
        "A very long repository description that was cut…",
        "A very long repository description that was cut off at the end",
      ),
    ).toBe(true);
    expect(isDuplicateGitHubText("…", "Anything at all")).toBe(false);
  });
});
