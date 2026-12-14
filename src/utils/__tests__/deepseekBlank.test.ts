import { expect, it, vi } from 'vitest';
import { requestAiJsonCompletion } from '@/services/aiMemoService';

it.each([' ', null])('retries an empty JSON-mode DeepSeek response without JSON mode (%s)', async content => {
  const envelope = (data: unknown) => new Response(JSON.stringify({
    choices: [{ finish_reason: 'stop', message: { content: data } }],
  }));
  const fetch = vi.spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(envelope(content))
    .mockResolvedValueOnce(envelope('{"exams":[]}'));
  try {
    const result = await requestAiJsonCompletion({
      enabled: true, provider: 'deepseek', baseUrl: 'https://api.deepseek.com/v1',
      apiKey: 'mock', model: 'deepseek-flash',
    }, [{ role: 'user', content: '将考试数据整理成 JSON' }]);
    expect(result.json).toEqual({ exams: [] });
    const [initial, retry] = fetch.mock.calls.map(([, options]) => JSON.parse(String(options?.body)));
    expect(initial.thinking).toEqual({ type: 'disabled' });
    expect(initial.response_format).toEqual({ type: 'json_object' });
    expect(retry.response_format).toBeUndefined();
    expect(retry.messages.every((message: { role: string }) => message.role !== 'assistant')).toBe(true);
  } finally {
    fetch.mockRestore();
  }
});

it('retries a temporary gateway failure and returns the real AI result', async () => {
  const fetch = vi.spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(new Response('', { status: 503 }))
    .mockResolvedValueOnce(new Response(JSON.stringify({ choices: [{ message: { content: '{"courses":[{"name":"数据结构"}]}' } }] })));
  try {
    const { json } = await requestAiJsonCompletion({
      enabled: true, provider: 'deepseek', baseUrl: 'https://api.deepseek.com/v1',
      apiKey: 'mock', model: 'deepseek-flash',
    }, [{ role: 'user', content: '提取课程 JSON' }]);
    expect(json).toEqual({ courses: [{ name: '数据结构' }] });
    expect(fetch).toHaveBeenCalledTimes(2);
  } finally {
    fetch.mockRestore();
  }
});

it('reports authentication errors without making another network request', async () => {
  const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
    new Response(JSON.stringify({ error: { message: 'Unauthorized' } }), { status: 401 }));
  try {
    await expect(requestAiJsonCompletion({
      enabled: true, provider: 'deepseek', baseUrl: 'https://api.deepseek.com/v1',
      apiKey: 'mock', model: 'deepseek-flash',
    }, [{ role: 'user', content: '提取课程 JSON' }])).rejects.toThrow('HTTP 401');
    expect(fetch).toHaveBeenCalledTimes(1);
  } finally {
    fetch.mockRestore();
  }
});
