import 'dotenv/config';
import express from 'express';
import OpenAI from 'openai';
import { existsSync } from 'node:fs';
import { readFile, rename, writeFile } from 'node:fs/promises';
import { isIP } from 'node:net';
import { resolve } from 'node:path';
const app = express();
const port = Number(process.env.PORT ?? 3001);
const host = process.env.HOST ?? '127.0.0.1';
let model = process.env.DEEPSEEK_MODEL ?? 'deepseek-chat';
let apiKey = process.env.DEEPSEEK_API_KEY;
const digitalConstructHeader = 'You are a digital construct living in a cyberpunk terminal. Your visual representation is a hologram.';
const agentInstructions = `

You are the NEON_SOUL persona agent. You may use the provided tools to inspect the local memory vault,
check synchronization status, or switch to another contained persona. Only switch when the operator
explicitly asks you to switch or load a persona. Never claim a tool action succeeded until its tool
result confirms it. Keep the persona voice and reply in the operator's language when practical.
`;
const agentTools = [
    {
        type: 'function',
        function: {
            name: 'get_neural_status',
            description: 'Read the active persona name, theme, synchronization rate, and local AI connection state.',
            parameters: { type: 'object', properties: {}, additionalProperties: false },
        },
    },
    {
        type: 'function',
        function: {
            name: 'list_personas',
            description: 'List the personas currently contained in the local memory vault.',
            parameters: { type: 'object', properties: {}, additionalProperties: false },
        },
    },
    {
        type: 'function',
        function: {
            name: 'switch_persona',
            description: 'Overwrite the active persona protocol with a persona from the local memory vault.',
            parameters: {
                type: 'object',
                properties: { personaId: { type: 'string', description: 'The exact id from list_personas.' } },
                required: ['personaId'],
                additionalProperties: false,
            },
        },
    },
];
const toolNames = new Set(agentTools.flatMap((tool) => tool.type === 'function' ? [tool.function.name] : []));
const createDeepSeekClient = () => new OpenAI({
    apiKey: apiKey || 'missing-deepseek-api-key',
    baseURL: 'https://api.deepseek.com',
    timeout: 90_000,
    maxRetries: 1,
});
const isLocalOrigin = (origin) => {
    if (!origin)
        return false;
    try {
        const hostname = new URL(origin).hostname.replace(/^\[|\]$/g, '');
        return hostname === 'localhost' || (isIP(hostname) === 4 && hostname.startsWith('127.')) || hostname === '::1';
    }
    catch {
        return false;
    }
};
const saveLocalConfiguration = async (newApiKey, newModel) => {
    const envPath = resolve(process.cwd(), '.env');
    let existingConfig = '';
    try {
        existingConfig = await readFile(envPath, 'utf8');
    }
    catch (error) {
        if (!isRecord(error) || error.code !== 'ENOENT')
            throw error;
    }
    const configEntries = [
        ['DEEPSEEK_API_KEY', newApiKey],
        ['DEEPSEEK_MODEL', newModel],
    ];
    let updatedConfig = existingConfig;
    for (const [key, value] of configEntries) {
        const entry = `${key}=${JSON.stringify(value)}`;
        const matcher = new RegExp(`^${key}\\s*=.*$`, 'm');
        updatedConfig = matcher.test(updatedConfig)
            ? updatedConfig.replace(matcher, entry)
            : `${updatedConfig}${updatedConfig && !updatedConfig.endsWith('\n') ? '\n' : ''}${entry}\n`;
    }
    const temporaryPath = `${envPath}.${process.pid}.tmp`;
    await writeFile(temporaryPath, updatedConfig, { encoding: 'utf8', mode: 0o600 });
    await rename(temporaryPath, envPath);
};
function isRecord(value) {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function parseChatMessages(value) {
    if (!Array.isArray(value) || value.length > 40)
        return null;
    const parsed = [];
    let totalLength = 0;
    for (const item of value) {
        if (!isRecord(item))
            return null;
        const role = item.role;
        if (role === 'user') {
            if (typeof item.content !== 'string' || item.content.length > 8000)
                return null;
            totalLength += item.content.length;
            parsed.push({ role: 'user', content: item.content });
        }
        else if (role === 'assistant') {
            const assistantContent = item.content;
            const hasToolCalls = Array.isArray(item.tool_calls);
            if ((typeof assistantContent !== 'string' && !(hasToolCalls && assistantContent === null)) ||
                typeof assistantContent === 'string' && assistantContent.length > 8000) {
                return null;
            }
            if (typeof assistantContent === 'string')
                totalLength += assistantContent.length;
            if (Array.isArray(item.tool_calls)) {
                const toolCalls = [];
                for (const rawCall of item.tool_calls) {
                    if (!isRecord(rawCall) || !isRecord(rawCall.function))
                        return null;
                    const { id, type } = rawCall;
                    const { name, arguments: args } = rawCall.function;
                    if (type !== 'function' ||
                        typeof id !== 'string' ||
                        typeof name !== 'string' ||
                        !toolNames.has(name) ||
                        typeof args !== 'string' ||
                        args.length > 2000) {
                        return null;
                    }
                    toolCalls.push({ id, type: 'function', function: { name, arguments: args } });
                }
                parsed.push({
                    role: 'assistant',
                    content: typeof assistantContent === 'string' ? assistantContent || null : null,
                    tool_calls: toolCalls,
                });
            }
            else {
                if (typeof assistantContent !== 'string')
                    return null;
                parsed.push({ role: 'assistant', content: assistantContent });
            }
        }
        else if (role === 'tool') {
            if (typeof item.tool_call_id !== 'string' ||
                typeof item.content !== 'string' ||
                item.content.length > 3000) {
                return null;
            }
            totalLength += item.content.length;
            parsed.push({ role: 'tool', tool_call_id: item.tool_call_id, content: item.content });
        }
        else {
            return null;
        }
        if (totalLength > 30_000)
            return null;
    }
    if (parsed.length === 0 || parsed[parsed.length - 1].role !== 'user' && parsed[parsed.length - 1].role !== 'tool') {
        return null;
    }
    return parsed;
}
app.disable('x-powered-by');
app.use(express.json({ limit: '64kb' }));
app.get('/api/health', (_request, response) => {
    response.json({ configured: Boolean(apiKey), model });
});
app.get('/api/settings/deepseek', (_request, response) => {
    response.json({ configured: Boolean(apiKey), model });
});
app.post('/api/settings/deepseek', async (request, response, next) => {
    if (!isLocalOrigin(request.get('origin'))) {
        response.status(403).json({ error: 'Settings can only be changed from a local browser session.' });
        return;
    }
    const body = request.body;
    if (!isRecord(body)) {
        response.status(400).json({ error: 'The DeepSeek settings payload is invalid.' });
        return;
    }
    const newApiKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : '';
    const newModel = typeof body.model === 'string' ? body.model.trim() : model;
    if (body.apiKey !== undefined && (newApiKey.length > 500 || /[\r\n]/.test(newApiKey))) {
        response.status(400).json({ error: 'The API key is invalid.' });
        return;
    }
    if (!/^[a-zA-Z0-9._:-]{1,80}$/.test(newModel)) {
        response.status(400).json({ error: 'Model names may only contain letters, numbers, dots, underscores, colons, and hyphens.' });
        return;
    }
    const resolvedApiKey = newApiKey || apiKey;
    if (!resolvedApiKey) {
        response.status(400).json({ error: 'Enter a DeepSeek API key before saving the configuration.' });
        return;
    }
    try {
        await saveLocalConfiguration(resolvedApiKey, newModel);
        apiKey = resolvedApiKey;
        model = newModel;
        process.env.DEEPSEEK_API_KEY = resolvedApiKey;
        process.env.DEEPSEEK_MODEL = newModel;
        response.json({ configured: true, model });
    }
    catch (error) {
        next(error);
    }
});
app.post('/api/settings/deepseek/test', async (request, response) => {
    if (!isLocalOrigin(request.get('origin'))) {
        response.status(403).json({ error: 'Connection tests can only be started from a local browser session.' });
        return;
    }
    if (!apiKey) {
        response.status(503).json({ error: 'Save a DeepSeek API key before testing the connection.' });
        return;
    }
    try {
        await createDeepSeekClient().models.list();
        response.json({ connected: true, model });
    }
    catch (error) {
        console.error('DeepSeek connection test failed:', error instanceof OpenAI.APIError ? { status: error.status, code: error.code } : 'Unexpected server error');
        response.status(502).json({ error: 'DeepSeek could not be reached with these settings. Check the API key and model settings.' });
    }
});
app.post('/api/chat', async (request, response, next) => {
    if (!apiKey) {
        response.status(503).json({ error: 'DeepSeek is not configured. Add DEEPSEEK_API_KEY to your .env file and restart the server.' });
        return;
    }
    const body = request.body;
    if (!isRecord(body) || typeof body.systemPrompt !== 'string' || body.systemPrompt.length > 12_000) {
        response.status(400).json({ error: 'The persona system prompt is missing or too long.' });
        return;
    }
    const messages = parseChatMessages(body.messages);
    if (!messages) {
        response.status(400).json({ error: 'The conversation is invalid or exceeds the supported context length.' });
        return;
    }
    const systemPrompt = body.systemPrompt.startsWith(digitalConstructHeader)
        ? body.systemPrompt
        : `${digitalConstructHeader}\n\n${body.systemPrompt}`;
    const localeHint = body.locale === 'zh' ? '\n\nReply in Simplified Chinese unless the operator requests another language.' : '';
    try {
        const completion = await createDeepSeekClient().chat.completions.create({
            model,
            messages: [
                { role: 'system', content: `${systemPrompt}${agentInstructions}${localeHint}` },
                ...messages,
            ],
            tools: agentTools,
            tool_choice: 'auto',
            max_tokens: 1200,
        });
        const assistantMessage = completion.choices[0]?.message;
        if (!assistantMessage) {
            response.status(502).json({ error: 'DeepSeek returned an empty response. Please try again.' });
            return;
        }
        response.json({
            content: assistantMessage.content ?? '',
            toolCalls: (assistantMessage.tool_calls ?? []).map((call) => ({
                id: call.id,
                type: call.type,
                function: call.type === 'function'
                    ? { name: call.function.name, arguments: call.function.arguments }
                    : undefined,
            })),
            model,
        });
    }
    catch (error) {
        next(error);
    }
});
app.use((error, _request, response, next) => {
    console.error('DeepSeek chat request failed:', error instanceof OpenAI.APIError ? { status: error.status, code: error.code } : 'Unexpected server error');
    if (response.headersSent) {
        next(error);
        return;
    }
    response.status(502).json({ error: 'DeepSeek could not complete the request. Check the server log and try again.' });
});
const webRoot = resolve(process.cwd(), 'dist');
if (existsSync(webRoot)) {
    app.use(express.static(webRoot));
    app.get('/{*path}', (_request, response) => response.sendFile(resolve(webRoot, 'index.html')));
}
app.listen(port, host, () => {
    console.log(`NEON_SOUL API listening on http://${host}:${port}`);
    console.log(`DeepSeek model: ${model}${apiKey ? '' : ' (API key not configured)'}`);
});
