import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { SessionProvider } from 'next-auth/react';
import type { Session } from 'next-auth';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ProjectSettingsPage from '@/app/projects/[id]/settings/page';
import { ToastProvider } from '@/lib/context/ToastContext';
import { jsonResponse, llmHookHarness } from '../fixtures/llm-hook-harness';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }), useParams: () => ({ id: 'project' }), usePathname: () => '/projects/project/settings', useSearchParams: () => new URLSearchParams() }));
const session: Session = { user: { id: 'owner', name: 'Fixture Owner' }, accessToken: 'fixture-token', expires: '2099-01-01T00:00:00Z' };

function mount(...broken: string[]) {
  const failing = new Set(broken);
  let prSettings: { pr_approval_required: number; github_integration: object | null } = { pr_approval_required: 2, github_integration: null };
  let hold: Promise<void> | undefined;
  class Socket extends EventTarget { static OPEN = 1; static CONNECTING = 0; readyState = 1; close = vi.fn(); }
  vi.stubGlobal('WebSocket', Socket);
  const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(input)).pathname;
    if (hold && broken.some((end) => path.endsWith(end))) await hold;
    for (const end of failing) if (path.endsWith(end)) return jsonResponse({ detail: 'Refused for now' }, 403);
    if (path === '/api/v1/projects/project') return jsonResponse({ id: 'project', name: 'Ontology', user_role: 'owner', owner_id: 'owner', member_count: 1, label_preferences: [], source_file_path: null, is_public: true });
    if (path.endsWith('/pr-party/me')) return jsonResponse({ is_reviewer: false });
    if (path.endsWith('/notifications')) return jsonResponse({ items: [], unread_count: 0 });
    if (path.endsWith('/trust/members')) return jsonResponse([]);
    if (path.endsWith('/members')) return jsonResponse({ items: [{ id: 'm', user_id: 'owner', role: 'owner', user: { id: 'owner', name: 'Fixture Owner', email: 'owner@example.invalid' }, created_at: '2026-01-01T00:00:00Z' }], total: 1 });
    if (path.endsWith('/join-requests')) return jsonResponse({ items: [], total: 0 });
    if (path.endsWith('/pr-settings')) return jsonResponse(prSettings);
    if (path.endsWith('/github-token')) return jsonResponse({ has_token: true });
    if (path.endsWith('/github-repos')) return jsonResponse({ items: [{ full_name: 'acme/vocab', owner: 'acme', name: 'vocab', private: false, default_branch: 'main', html_url: 'https://github.com/acme/vocab' }], total: 1 });
    if (init?.method && init.method !== 'GET') throw new Error(`Unexpected mutation: ${init.method} ${path}`);
    return new Response('Ancillary setting unavailable', { status: 403 });
  });
  vi.stubGlobal('fetch', fetcher);
  const { wrapper: QueryWrapper } = llmHookHarness();
  render(<SessionProvider session={session} refetchOnWindowFocus={false}><QueryWrapper><ToastProvider><ProjectSettingsPage /></ToastProvider></QueryWrapper></SessionProvider>);
  return {
    recover: () => failing.clear(),
    /** Leaves the next answers unsent until the returned function runs. */
    pause: () => { let release = () => {}; hold = new Promise((resolve) => { release = () => { hold = undefined; resolve(); }; }); return release; },
    answer: (value: typeof prSettings) => { prSettings = value; },
    fetcher,
  };
}
const section = async (name: string) => within((await screen.findByRole('heading', { name })).closest('section')!);
async function retry(ui: Awaited<ReturnType<typeof section>>, message: string) {
  expect((await ui.findByRole('alert')).textContent).toBe(`${message} Refused for now`);
  return () => fireEvent.click(ui.getByRole('button', { name: 'Try again' }));
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('settings sections whose data did not load', () => {
  it('does not offer the default approval count as the saved one', async () => {
    const h = mount('/pr-settings'); const ui = await section('Pull Request Settings');
    const again = await retry(ui, 'Could not load the pull request settings.');
    expect(ui.queryByLabelText('Required Approvals')).toBeNull();
    expect(ui.queryByRole('button', { name: 'Save' })).toBeNull();
    h.recover(); again();
    expect((await ui.findByLabelText('Required Approvals') as HTMLInputElement).value).toBe('2');
  });

  it('does not present a project as unconnected to GitHub', async () => {
    const h = mount('/pr-settings'); const ui = await section('GitHub Integration');
    const again = await retry(ui, 'Could not load the GitHub connection.');
    expect(ui.queryByRole('button', { name: 'Connect to GitHub' })).toBeNull();
    h.recover(); again();
    expect(await ui.findByRole('button', { name: 'Connect to GitHub' })).toBeDefined();
  });

  it.each([
    { path: '/pr-settings', name: 'Pull Request Settings', message: 'Could not load the pull request settings.', loaded: 'Required Approvals' },
    { path: '/pr-settings', name: 'GitHub Integration', message: 'Could not load the GitHub connection.', loaded: 'Connect to GitHub' },
    { path: '/join-requests', name: 'Join Requests', message: 'Could not load the join requests.', loaded: 'No pending join requests.' },
    { path: '/projects/project/members', name: 'Team Members', message: 'Could not load the team members.', loaded: 'Fixture Owner' },
  ])('keeps the $name failure and its button in place while it tries again', async ({ path, name, message, loaded }) => {
    const h = mount(path); const ui = await section(name);
    const again = await retry(ui, message);
    const button = ui.getByRole('button', { name: 'Try again' }); button.focus();
    h.recover(); const release = h.pause(); again();
    expect(await ui.findByRole('button', { name: 'Trying again...' })).toBe(button);
    expect(document.activeElement).toBe(button);
    expect(ui.getByRole('alert').textContent).toContain(message);
    expect(ui.queryByLabelText('Required Approvals')).toBeNull();
    expect(ui.queryByRole('button', { name: 'Save' })).toBeNull();
    expect(ui.queryByRole('button', { name: 'Connect to GitHub' })).toBeNull();
    expect(ui.queryByText('No pending join requests.')).toBeNull();
    release();
    await waitFor(() => expect(ui.queryByRole('alert')).toBeNull());
    const [first] = [...ui.queryAllByLabelText(loaded), ...ui.queryAllByText(new RegExp(loaded))];
    expect(first).toBeDefined();
  });

  it('offers neither the approval count nor a GitHub setup before the first answer', async () => {
    const h = mount('/pr-settings'); h.recover(); const release = h.pause();
    const pulls = await section('Pull Request Settings'); const github = await section('GitHub Integration');
    expect(pulls.queryByLabelText('Required Approvals')).toBeNull();
    expect(github.queryByRole('button', { name: 'Connect to GitHub' })).toBeNull();
    release();
    expect((await pulls.findByLabelText('Required Approvals') as HTMLInputElement).value).toBe('2');
    expect(await github.findByRole('button', { name: 'Connect to GitHub' })).toBeDefined();
  });

  it('shows the saved approval count and GitHub connection from the first moment they appear', async () => {
    const h = mount('/pr-settings'); h.recover(); const release = h.pause();
    h.answer({ pr_approval_required: 2, github_integration: { id: 'github', repo_owner: 'acme', repo_name: 'vocab', repo_url: 'https://github.com/acme/vocab', default_branch: 'main', sync_enabled: true, sync_status: 'idle', webhooks_enabled: false } });
    await section('Pull Request Settings'); const github = await section('GitHub Integration');
    // Everything the sections show, including what is replaced before a query could see it.
    const counts = new Set<string>(); let offeredSetup = false;
    const watch = new MutationObserver(() => {
      const field = document.querySelector<HTMLInputElement>('#pr-approval');
      if (field) counts.add(field.value);
      offeredSetup ||= !!github.queryByText('Connect to GitHub');
    });
    watch.observe(document.body, { childList: true, subtree: true, attributes: true });
    release();
    await github.findByText('acme/vocab');
    await waitFor(() => expect(counts).toContain('2'));
    watch.disconnect();
    expect({ counts: [...counts], offeredSetup }).toEqual({ counts: ['2'], offeredSetup: false });
  });

  it('does not claim that nobody asked to join', async () => {
    const h = mount('/join-requests'); const ui = await section('Join Requests');
    const again = await retry(ui, 'Could not load the join requests.');
    expect(ui.queryByText('No pending join requests.')).toBeNull();
    h.recover(); again();
    expect(await ui.findByText('No pending join requests.')).toBeDefined();
  });

  it('does not show an empty team', async () => {
    const h = mount('/projects/project/members'); const ui = await section('Team Members');
    const again = await retry(ui, 'Could not load the team members.');
    h.recover(); again();
    expect(await ui.findByText(/Fixture Owner/)).toBeDefined();
    expect(ui.queryByRole('alert')).toBeNull();
  });

  it('does not claim that no GitHub account is connected', async () => {
    const h = mount('/github-token'); const ui = await section('GitHub Integration');
    fireEvent.click(await ui.findByRole('button', { name: 'Connect to GitHub' }));
    const again = await retry(ui, 'Could not check your GitHub account.');
    expect(ui.queryByRole('link', { name: 'review settings' })).toBeNull();
    h.recover(); again();
    expect(await ui.findByRole('button', { name: /acme\/vocab/ })).toBeDefined();
  });

  it('does not claim that no repositories exist, and repeats the same search', async () => {
    const h = mount('/github-repos'); const ui = await section('GitHub Integration');
    fireEvent.click(await ui.findByRole('button', { name: 'Connect to GitHub' }));
    let again = await retry(ui, 'Could not load your repositories.');
    expect(ui.queryByText('No repositories available')).toBeNull();
    fireEvent.change(ui.getByPlaceholderText('Search by name...'), { target: { value: 'voc' } });
    await waitFor(() => expect(h.fetcher.mock.calls.some(([url]) => String(url).includes('voc'))).toBe(true));
    again = await retry(ui, 'Could not load your repositories.');
    h.recover(); again();
    expect(await ui.findByRole('button', { name: /acme\/vocab/ })).toBeDefined();
    expect(String(h.fetcher.mock.calls.filter(([url]) => String(url).includes('/github-repos')).at(-1)![0])).toContain('voc');
  });
});
