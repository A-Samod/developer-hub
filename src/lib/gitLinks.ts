import type { LinkKind, LinkProvider } from '@/types/models';

export type ParsedLink = {
  url: string;
  kind: LinkKind;
  provider: LinkProvider;
  repo: string | null;
  ref: string | null;
  title: string;
};

function label(kind: LinkKind, ref: string | null, url: string): string {
  switch (kind) {
    case 'pull_request':
      return `PR #${ref}`;
    case 'issue':
      return `Issue #${ref}`;
    case 'branch':
      return ref ?? 'branch';
    case 'commit':
      return ref ? ref.slice(0, 7) : 'commit';
    default:
      try {
        const u = new URL(url);
        return u.hostname + (u.pathname !== '/' ? u.pathname : '');
      } catch {
        return url;
      }
  }
}

function make(
  url: string,
  provider: LinkProvider,
  repo: string | null,
  kind: LinkKind,
  ref: string | null,
): ParsedLink {
  return { url, provider, repo, kind, ref, title: label(kind, ref, url) };
}

/** Recognise PR / branch / commit / issue URLs from common git hosts. */
export function parseGitLink(input: string): ParsedLink | null {
  const raw = input.trim();
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  const url = u.toString();
  const host = u.hostname.toLowerCase();
  const parts = u.pathname.split('/').filter(Boolean).map(decodeURIComponent);

  if (host === 'github.com' && parts.length >= 2) {
    const repo = `${parts[0]}/${parts[1]}`;
    const [, , section, ...rest] = parts;
    if (section === 'pull' && rest[0]) return make(url, 'github', repo, 'pull_request', rest[0]);
    if (section === 'issues' && rest[0]) return make(url, 'github', repo, 'issue', rest[0]);
    if (section === 'commit' && rest[0]) return make(url, 'github', repo, 'commit', rest[0]);
    if (section === 'tree' && rest.length) return make(url, 'github', repo, 'branch', rest.join('/'));
    return make(url, 'github', repo, 'url', null);
  }

  if (host.includes('gitlab')) {
    const dash = parts.indexOf('-');
    if (dash > 1) {
      const repo = parts.slice(0, dash).join('/');
      const [section, ...rest] = parts.slice(dash + 1);
      if (section === 'merge_requests' && rest[0]) return make(url, 'gitlab', repo, 'pull_request', rest[0]);
      if (section === 'issues' && rest[0]) return make(url, 'gitlab', repo, 'issue', rest[0]);
      if (section === 'commit' && rest[0]) return make(url, 'gitlab', repo, 'commit', rest[0]);
      if (section === 'tree' && rest.length) return make(url, 'gitlab', repo, 'branch', rest.join('/'));
    }
    return make(url, 'gitlab', parts.slice(0, 2).join('/') || null, 'url', null);
  }

  if (host === 'bitbucket.org' && parts.length >= 2) {
    const repo = `${parts[0]}/${parts[1]}`;
    const [, , section, ...rest] = parts;
    if (section === 'pull-requests' && rest[0]) return make(url, 'bitbucket', repo, 'pull_request', rest[0]);
    if (section === 'issues' && rest[0]) return make(url, 'bitbucket', repo, 'issue', rest[0]);
    if ((section === 'commits' || section === 'commit') && rest[0])
      return make(url, 'bitbucket', repo, 'commit', rest[0]);
    if (section === 'branch' && rest.length) return make(url, 'bitbucket', repo, 'branch', rest.join('/'));
    return make(url, 'bitbucket', repo, 'url', null);
  }

  if (host === 'dev.azure.com' || host.endsWith('.visualstudio.com')) {
    const git = parts.indexOf('_git');
    if (git >= 0 && parts[git + 1]) {
      const repo = parts[git + 1];
      const [section, id] = parts.slice(git + 2);
      if (section === 'pullrequest' && id) return make(url, 'azure_devops', repo, 'pull_request', id);
      if (section === 'commit' && id) return make(url, 'azure_devops', repo, 'commit', id);
      const version = u.searchParams.get('version');
      if (version?.startsWith('GB')) return make(url, 'azure_devops', repo, 'branch', version.slice(2));
      return make(url, 'azure_devops', repo, 'url', null);
    }
    return make(url, 'azure_devops', null, 'url', null);
  }

  return make(url, 'other', null, 'url', null);
}

export function slugify(text: string, max = 40): string {
  return text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, max)
    .replace(/-+$/g, '');
}

/** Suggested branch name, e.g. feature/OFF-42-fix-invoice-parser. */
export function branchName(taskKey: string, title: string, type = 'feature'): string {
  const slug = slugify(title);
  return `${type}/${taskKey}${slug ? `-${slug}` : ''}`;
}
