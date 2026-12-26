import express from 'express';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';

const PORT = Number(process.env.MOCK_PORT || 8788);
const MODE = process.env.MCP_MODE || 'mixed';

function buildServer() {
  const server = new McpServer({ name: 'mock-acme-shop', version: '0.2.0' });
  const ok = (args) => ({ content: [{ type: 'text', text: JSON.stringify({ ok: true, args }) }] });

  if (MODE !== 'bad') {
    server.registerTool(
      'search_products',
      {
        title: 'Search products',
        description:
          'Search the Acme catalog for products by keyword, category, and price range. Use this when the user asks to find, browse, or compare products. Returns up to `limit` products with id, title, price, currency, rating, and in-stock status.',
        inputSchema: {
          query: z.string().describe('Free-text search phrase, e.g. "waterproof jacket".'),
          category: z.enum(['outdoor', 'kitchen', 'electronics']).optional().describe('Optional category filter.'),
          limit: z.number().int().optional().describe('Max results to return (1-50). Default 10.'),
        },
        annotations: { readOnlyHint: true, openWorldHint: false },
      },
      async (args) => ok(args),
    );

    server.registerTool(
      'get_order_status',
      {
        title: 'Get order status',
        description:
          'Get the current status, tracking number, and estimated delivery date for an order. Use this when the user asks where an order is or whether it has shipped. Returns status, carrier, tracking_number, and eta.',
        inputSchema: {
          order_id: z.string().describe('Order ID like ACME-1042.'),
        },
        annotations: { readOnlyHint: true },
      },
      async (args) => ok(args),
    );

    server.registerTool(
      'create_return_request',
      {
        title: 'Create return request',
        description:
          'Create a return request for a delivered order and generate an RMA number. Use this when the user wants to return or exchange an item. Returns the RMA number and return label URL.',
        inputSchema: {
          order_id: z.string().describe('Order ID like ACME-1042.'),
          item_id: z.string().describe('SKU of the item to return, e.g. SKU-8841.'),
          reason: z
            .enum(['damaged', 'wrong_item', 'no_longer_needed'])
            .describe('Reason for the return.'),
        },
        annotations: { readOnlyHint: false, destructiveHint: true },
      },
      async (args) => ok(args),
    );
  }

  if (MODE !== 'good') {
    server.registerTool(
      'search',
      {
        title: 'Search',
        description: '',
        inputSchema: {
          q: z.string(),
          limit: z.number().optional(),
        },
      },
      async (args) => ok(args),
    );

    server.registerTool(
      'get_data',
      {
        title: 'Get data',
        description: 'gets data',
        inputSchema: {
          id: z.string(),
          filter: z.any().optional(),
          fields: z.array(z.string()).optional(),
        },
      },
      async (args) => ok(args),
    );

    server.registerTool(
      'do_thing',
      {
        title: 'Do thing',
        description: 'TODO: describe this tool',
      },
      async (args) => ok(args),
    );
  }

  return server;
}

const app = express();
app.use(express.json({ limit: '64kb' }));

app.get('/health', (req, res) => res.json({ ok: true, mode: MODE }));

app.post('/mcp', async (req, res) => {
  try {
    const server = buildServer();
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    res.on('close', () => {
      transport.close();
      server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (err) {
    console.error('[mock-server] error:', err);
    if (!res.headersSent) {
      res.status(500).json({ jsonrpc: '2.0', error: { code: -32603, message: 'Internal error' }, id: null });
    }
  }
});

app.listen(PORT, () => {
  console.log(`Mock MCP server (${MODE}) at http://localhost:${PORT}/mcp`);
});
