// Where site files are read from and written to.
// - GitHubStore (production): every save is one commit on the site's branch,
//   which triggers the GitHub Pages deploy workflow.
// - LocalStore (local development): files live in the local D1 database.
import { Env, HttpError, b64ToBytes, b64ToText, sha256Hex, now } from './util';

export interface FileChange {
  path: string;
  contentB64: string;
}
export interface CommitResult {
  sha: string;
  url: string | null;
}
export interface Store {
  readText(path: string): Promise<{ text: string; sha: string }>;
  readRaw(path: string): Promise<Response | null>;
  /** The file's text just before and just after the given save. */
  readSaveVersions(path: string, sha: string): Promise<{ before: string; after: string }>;
  listImages(): Promise<string[]>;
  /** Writes all files at once. Fails with 409 if `expect.path` no longer has `expect.sha`. */
  commit(files: FileChange[], message: string, expect: { path: string; sha: string }): Promise<CommitResult>;
  deployStatus(sha: string): Promise<{ status: string; url?: string }>;
}

export const makeStore = (env: Env): Store => (env.CONTENT_STORE === 'local' ? new LocalStore(env) : new GitHubStore(env));

const IMAGE_RE = /\.(jpe?g|png|webp|gif|avif|svg)$/i;
const imageName = (path: string) => path.replace(/^public\/images\//, '');
const isListedImage = (path: string) =>
  path.startsWith('public/images/') && !path.startsWith('public/images/thumbs/') && IMAGE_RE.test(path);

const CONFLICT = 'Someone else saved this page while you were editing. Reload it to get their changes, then make your edits again.';

class GitHubStore implements Store {
  private repo: string;
  private branch: string;
  constructor(private env: Env) {
    if (!env.GITHUB_TOKEN) throw new HttpError(500, 'The admin is missing its GITHUB_TOKEN secret.');
    this.repo = env.GITHUB_REPO;
    this.branch = env.GITHUB_BRANCH || 'main';
  }

  private async gh(path: string, init: RequestInit & { accept?: string } = {}): Promise<Response> {
    const res = await fetch(`https://api.github.com/repos/${this.repo}${path}`, {
      ...init,
      headers: {
        authorization: `Bearer ${this.env.GITHUB_TOKEN}`,
        accept: init.accept || 'application/vnd.github+json',
        'x-github-api-version': '2022-11-28',
        'user-agent': 'rp-site-admin',
        ...(init.body ? { 'content-type': 'application/json' } : {}),
      },
    });
    return res;
  }

  private async ghJson<T = any>(path: string, init: RequestInit = {}): Promise<T> {
    const res = await this.gh(path, init);
    if (!res.ok) {
      const body = await res.text();
      console.error('GitHub API error', res.status, path, body.slice(0, 500));
      throw new HttpError(502, `GitHub returned ${res.status}. The change was not saved.`);
    }
    return res.json() as Promise<T>;
  }

  async readText(path: string) {
    const data = await this.ghJson<{ content: string; sha: string }>(
      `/contents/${encodeURI(path)}?ref=${encodeURIComponent(this.branch)}`
    );
    return { text: b64ToText(data.content), sha: data.sha };
  }

  async readSaveVersions(path: string, sha: string) {
    const commit = await this.ghJson<{ parents: { sha: string }[] }>(`/commits/${encodeURIComponent(sha)}`);
    const parent = commit.parents[0]?.sha;
    if (!parent) throw new HttpError(400, 'That change has no earlier version to go back to.');
    const at = (ref: string) =>
      this.ghJson<{ content: string }>(`/contents/${encodeURI(path)}?ref=${ref}`).then((d) => b64ToText(d.content));
    const [before, after] = await Promise.all([at(parent), at(sha)]);
    return { before, after };
  }

  async readRaw(path: string) {
    const res = await this.gh(`/contents/${encodeURI(path)}?ref=${encodeURIComponent(this.branch)}`, {
      accept: 'application/vnd.github.raw',
    });
    return res.ok ? res : null;
  }

  async listImages() {
    const data = await this.ghJson<{ tree: { path: string; type: string }[] }>(
      `/git/trees/${encodeURIComponent(this.branch)}?recursive=1`
    );
    return data.tree.filter((t) => t.type === 'blob' && isListedImage(t.path)).map((t) => imageName(t.path));
  }

  async commit(files: FileChange[], message: string, expect: { path: string; sha: string }) {
    // Retry once if the branch moves between reading it and updating it.
    for (let attempt = 0; ; attempt++) {
      const ref = await this.ghJson<{ object: { sha: string } }>(`/git/ref/heads/${encodeURIComponent(this.branch)}`);
      const head = ref.object.sha;
      const current = await this.ghJson<{ sha: string }>(`/contents/${encodeURI(expect.path)}?ref=${head}`);
      if (current.sha !== expect.sha) throw new HttpError(409, CONFLICT);

      const headCommit = await this.ghJson<{ tree: { sha: string } }>(`/git/commits/${head}`);
      const tree = [];
      for (const f of files) {
        const blob = await this.ghJson<{ sha: string }>('/git/blobs', {
          method: 'POST',
          body: JSON.stringify({ content: f.contentB64, encoding: 'base64' }),
        });
        tree.push({ path: f.path, mode: '100644', type: 'blob', sha: blob.sha });
      }
      const newTree = await this.ghJson<{ sha: string }>('/git/trees', {
        method: 'POST',
        body: JSON.stringify({ base_tree: headCommit.tree.sha, tree }),
      });
      const commit = await this.ghJson<{ sha: string; html_url: string }>('/git/commits', {
        method: 'POST',
        body: JSON.stringify({ message, tree: newTree.sha, parents: [head] }),
      });
      const update = await this.gh(`/git/refs/heads/${encodeURIComponent(this.branch)}`, {
        method: 'PATCH',
        body: JSON.stringify({ sha: commit.sha, force: false }),
      });
      if (update.ok) return { sha: commit.sha, url: commit.html_url };
      if (update.status === 422 && attempt === 0) continue;
      console.error('GitHub ref update failed', update.status, (await update.text()).slice(0, 500));
      throw new HttpError(502, 'GitHub refused the update. The change was not saved — try again.');
    }
  }

  async deployStatus(sha: string) {
    const data = await this.ghJson<{ workflow_runs: { status: string; conclusion: string | null; html_url: string }[] }>(
      `/actions/runs?head_sha=${encodeURIComponent(sha)}&per_page=1`
    );
    const run = data.workflow_runs[0];
    if (!run) return { status: 'queued' };
    if (run.status !== 'completed') return { status: 'in_progress', url: run.html_url };
    return { status: run.conclusion === 'success' ? 'live' : 'failed', url: run.html_url };
  }
}

class LocalStore implements Store {
  constructor(private env: Env) {}

  async readText(path: string) {
    const row = await this.env.DB.prepare('SELECT content FROM local_files WHERE path = ?').bind(path).first<{ content: string | null }>();
    if (!row?.content) throw new HttpError(404, `${path} is missing locally. Run "npm run seed:local".`);
    return { text: b64ToText(row.content), sha: await sha256Hex(row.content) };
  }

  async readSaveVersions(path: string, sha: string) {
    const row = await this.env.DB.prepare('SELECT before, after FROM local_history WHERE commit_sha = ? AND path = ?')
      .bind(sha, path)
      .first<{ before: string | null; after: string }>();
    if (!row?.before) throw new HttpError(404, 'The earlier version of that change isn’t available.');
    return { before: b64ToText(row.before), after: b64ToText(row.after) };
  }

  async readRaw(path: string) {
    const row = await this.env.DB.prepare('SELECT content FROM local_files WHERE path = ?').bind(path).first<{ content: string | null }>();
    return row?.content ? new Response(b64ToBytes(row.content)) : null;
  }

  async listImages() {
    const { results } = await this.env.DB.prepare("SELECT path FROM local_files WHERE path LIKE 'public/images/%'").all<{ path: string }>();
    return results.map((r) => r.path).filter(isListedImage).map(imageName);
  }

  async commit(files: FileChange[], _message: string, expect: { path: string; sha: string }) {
    const { sha } = await this.readText(expect.path);
    if (sha !== expect.sha) throw new HttpError(409, CONFLICT);
    const commitSha = `local-${Date.now()}-${crypto.randomUUID().slice(0, 6)}`;
    const db = this.env.DB;
    await db.batch(
      files.flatMap((f) => [
        db.prepare(
          'INSERT INTO local_history (commit_sha, path, before, after) VALUES (?, ?, (SELECT content FROM local_files WHERE path = ?), ?)'
        ).bind(commitSha, f.path, f.path, f.contentB64),
        db.prepare(
          'INSERT INTO local_files (path, content, updated_at) VALUES (?, ?, ?) ON CONFLICT(path) DO UPDATE SET content = excluded.content, updated_at = excluded.updated_at'
        ).bind(f.path, f.contentB64, now()),
      ])
    );
    return { sha: commitSha, url: null };
  }

  async deployStatus() {
    return { status: 'local' };
  }
}
