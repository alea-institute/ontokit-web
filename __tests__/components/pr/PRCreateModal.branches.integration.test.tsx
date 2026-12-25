import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { BranchProvider, branchQueryKeys } from '@/lib/context/BranchContext';
import { PRCreateModal } from '@/components/pr/PRCreateModal';
import { jsonResponse, llmHookHarness } from '../../fixtures/llm-hook-harness';
afterEach(() => { cleanup(); vi.unstubAllGlobals(); sessionStorage.clear(); });
it('initializes the target from late branch data and preserves an explicit target on refresh', async () => {
  let release!: (value: Response) => void;
  vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(resolve => { release = resolve; })));
  const { wrapper, client } = llmHookHarness();
  render(<BranchProvider projectId="p" initialBranch="feature"><PRCreateModal projectId="p" accessToken="token" isOpen onClose={() => {}} onCreated={() => {}} /></BranchProvider>, { wrapper });
  const response = { items: [{ name: 'feature' }, { name: 'develop' }, { name: 'release' }], current_branch: 'feature', default_branch: 'develop' };
  await act(async () => release(jsonResponse(response)));
  const target = screen.getAllByRole('combobox')[1] as HTMLSelectElement;
  await waitFor(() => expect(target.value).toBe('develop'));
  fireEvent.change(target, { target: { value: 'release' } });
  await act(async () => { client.setQueryData(branchQueryKeys.list('p'), { ...response, default_branch: 'feature' }); });
  expect(target.value).toBe('release');
});

it('submits the branch its menu shows when the remembered branch no longer exists', async () => {
  sessionStorage.setItem('ontokit:branch:p', 'deleted-branch');
  const fetcher = vi.fn(async (_url: unknown, init?: RequestInit) => init?.method === 'POST'
    ? new Response('Branch is behind', { status: 409 })
    : jsonResponse({ items: [{ name: 'feature' }, { name: 'main' }], current_branch: 'feature', default_branch: 'main' }));
  vi.stubGlobal('fetch', fetcher);
  const { wrapper } = llmHookHarness();
  render(<BranchProvider projectId="p" accessToken="token"><PRCreateModal projectId="p" accessToken="token" isOpen onClose={() => {}} /></BranchProvider>, { wrapper });
  await waitFor(() => expect(screen.getAllByRole('option')).toHaveLength(4));
  expect((screen.getByLabelText('From') as HTMLSelectElement).value).toBe('feature');
  fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'New axiom' } });
  fireEvent.click(screen.getByRole('button', { name: 'Create Pull Request' }));
  expect((await screen.findByRole('alert')).textContent).toBe('Branch is behind');
  const sent = fetcher.mock.calls.find(([, init]) => init?.method === 'POST')!;
  expect(JSON.parse(String(sent[1]?.body))).toMatchObject({ source_branch: 'feature', target_branch: 'main' });
});
