#!/usr/bin/env node
/**
 * null-mcp: MCP stdio server spawned by a CLI for one Null run (master prompt §13).
 * It only relays to the core over the local IPC socket; all policy runs in the core.
 */
import { connect, type Socket } from 'node:net';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { MCP_TOOL_DESCRIPTIONS, MCP_TOOL_SCHEMAS, type McpToolName } from '../mcp/tools';

const socketPath = process.env.NULL_CORE_SOCKET;
const runId = process.env.NULL_RUN_ID;
const token = process.env.NULL_RUN_TOKEN;
const enabled = (process.env.NULL_TOOLS ?? Object.keys(MCP_TOOL_SCHEMAS).join(',')).split(',').filter(Boolean) as McpToolName[];
if (!socketPath || !runId || !token) {
  process.stderr.write('null-mcp: missing NULL_CORE_SOCKET / NULL_RUN_ID / NULL_RUN_TOKEN\n');
  process.exit(2);
}

let sock: Socket | null = null;
let buf = '';
let nextId = 1;
const waiting = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();

function ensureSocket(): Socket {
  if (sock && !sock.destroyed) return sock;
  sock = connect(socketPath as string);
  sock.on('data', (c) => {
    buf += c.toString('utf8');
    let i: number;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i);
      buf = buf.slice(i + 1);
      try {
        const msg = JSON.parse(line) as { id: number; result?: unknown; error?: string };
        const w = waiting.get(msg.id);
        if (!w) continue;
        waiting.delete(msg.id);
        if (msg.error) w.reject(new Error(msg.error));
        else w.resolve(msg.result);
      } catch {
        /* ignore malformed */
      }
    }
  });
  sock.on('error', (e) => {
    for (const w of waiting.values()) w.reject(e);
    waiting.clear();
  });
  return sock;
}

function call(method: string, params: unknown): Promise<unknown> {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject });
    ensureSocket().write(`${JSON.stringify({ id, runId, token, method, params })}\n`);
  });
}

const server = new Server({ name: 'null', version: '0.1.0' }, { capabilities: { tools: {} } });

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [...new Set<McpToolName>(['approve', ...enabled])]
    .filter((n) => n in MCP_TOOL_SCHEMAS)
    .map((n) => ({ name: n, description: MCP_TOOL_DESCRIPTIONS[n], inputSchema: z.toJSONSchema(MCP_TOOL_SCHEMAS[n]) as { type: 'object' } })),
}));

server.setRequestHandler(CallToolRequestSchema, async (req) => {
  try {
    const res = (await call('tool', { name: req.params.name, input: req.params.arguments ?? {} })) as { content: { type: 'text'; text: string }[]; isError?: boolean };
    return res;
  } catch (e) {
    return { content: [{ type: 'text', text: `Null core error: ${e instanceof Error ? e.message : String(e)}` }], isError: true };
  }
});

await server.connect(new StdioServerTransport());
