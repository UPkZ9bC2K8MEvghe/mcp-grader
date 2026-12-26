export const SAMPLE_SERVER_INFO = { name: 'acme-shop-mcp', version: '1.2.0' };

export const SAMPLE_TOOLS = [
  {
    name: 'search_products',
    title: 'Search products',
    description:
      'Search the Acme catalog for products by keyword, category, and price range. Use this when the user asks to find, browse, or compare products. Returns up to `limit` products with id, title, price, currency, rating, and in-stock status.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Free-text search phrase, e.g. "waterproof jacket".' },
        category: { type: 'string', enum: ['outdoor', 'kitchen', 'electronics'], description: 'Optional category filter.' },
        limit: { type: 'integer', description: 'Max results to return (1-50). Default 10.' },
      },
      required: ['query'],
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: 'get_order_status',
    title: 'Get order status',
    description:
      'Get the current status, tracking number, and estimated delivery date for an order. Use this when the user asks where an order is or whether it has shipped. Returns status, carrier, tracking_number, and eta.',
    inputSchema: {
      type: 'object',
      properties: {
        order_id: { type: 'string', description: 'Order ID like ACME-1042.' },
      },
      required: ['order_id'],
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'create_return_request',
    title: 'Create return request',
    description:
      'Create a return request for a delivered order and generate an RMA number. Use this when the user wants to return or exchange an item. Returns the RMA number and return label URL.',
    inputSchema: {
      type: 'object',
      properties: {
        order_id: { type: 'string', description: 'Order ID like ACME-1042.' },
        item_id: { type: 'string', description: 'SKU of the item to return, e.g. SKU-8841.' },
        reason: { type: 'string', enum: ['damaged', 'wrong_item', 'no_longer_needed'], description: 'Reason for the return.' },
      },
      required: ['order_id', 'item_id', 'reason'],
    },
    annotations: { readOnlyHint: false, destructiveHint: true },
  },
  {
    name: 'calculate_shipping_cost',
    title: 'Calculate shipping cost',
    description:
      'Calculate shipping cost and delivery estimate between two postal codes for a cart. Use this when the user asks how much shipping costs or how long delivery takes. Returns cost, currency, and estimated days.',
    inputSchema: {
      type: 'object',
      properties: {
        origin_zip: { type: 'string', description: 'Origin postal code, e.g. 10001.' },
        destination_zip: { type: 'string', description: 'Destination postal code, e.g. 94107.' },
        weight_kg: { type: 'number', description: 'Total cart weight in kilograms.' },
        express: { type: 'boolean', description: 'True for express shipping.' },
      },
      required: ['origin_zip', 'destination_zip', 'weight_kg'],
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'track_shipment',
    title: 'Track shipment',
    description:
      'Track a shipment by tracking number and return the latest carrier scan events. Use this when the user asks for live tracking updates. Returns the latest events with timestamps and location.',
    inputSchema: {
      type: 'object',
      properties: {
        tracking_number: { type: 'string', description: 'Carrier tracking number.' },
        carrier: { type: 'string', enum: ['ups', 'fedex', 'usps', 'dhl'], description: 'Carrier code.' },
      },
      required: ['tracking_number'],
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'list_categories',
    title: 'List categories',
    description:
      'List all product categories with product counts. Use this when the user wants to browse the catalog structure. Takes no arguments. Returns category slugs, display names, and counts.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'search',
    description: '',
    inputSchema: {
      type: 'object',
      properties: {
        q: { type: 'string' },
        limit: { type: 'number' },
      },
      required: ['q', 'page'],
    },
  },
  {
    name: 'get_data',
    description: 'gets data',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        filter: {},
        fields: { type: 'array' },
      },
      required: ['id'],
    },
  },
  {
    name: 'update_record',
    description:
      'Updates a record in the database with new values and returns the updated record. Use this when the user wants to change something in a record.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        name: { type: 'string' },
        email: { type: 'string' },
        phone: { type: 'string' },
        address: { type: 'string' },
        city: { type: 'string' },
        country: { type: 'string' },
        notes: { type: 'string' },
        tags: { type: 'array' },
      },
    },
  },
  {
    name: 'do_thing',
    description: 'TODO: describe this tool',
  },
];
