import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, {type Request, type Response} from 'express';
import {Bot, webhookCallback} from 'grammy';
import {createRemoteJWKSet, jwtVerify} from 'jose';

interface FirebaseAppletConfig {
  projectId: string;
  firestoreDatabaseId?: string;
}

interface OrderItemRecord {
  productId?: string;
  title?: string;
  price?: number;
  quantity?: number;
  lineTotal?: number;
}

interface OrderRecord {
  orderNumber?: string;
  buyerUid?: string;
  fullName?: string;
  phone?: string;
  city?: string;
  address?: string;
  paymentMethod?: string;
  comment?: string;
  items?: OrderItemRecord[];
  subtotal?: number;
  deliveryFee?: number;
  total?: number;
}

interface ProductRecord {
  id?: string;
  title?: string;
  price?: number;
  categoryId?: string;
  categoryName?: string;
  sellerUid?: string;
  sellerName?: string;
}

const PORT = Number(process.env.PORT) || 3000;
const IS_PRODUCTION =
  process.env.NODE_ENV === 'production' ||
  !process.env.NODE_ENV ||
  process.env.NODE_ENV !== 'development';

const TELEGRAM_BOT_TOKEN = String(process.env.TELEGRAM_BOT_TOKEN || '').trim();
const WEBHOOK_SECRET = String(process.env.WEBHOOK_SECRET || '').trim();
const PUBLIC_URL = String(process.env.PUBLIC_URL || '')
  .trim()
  .replace(/\/+$/, '');
const ADMIN_CHAT_ID = String(process.env.ADMIN_CHAT_ID || '').trim();

const FIREBASE_JWKS = createRemoteJWKSet(
  new URL(
    'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com',
  ),
);

const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 10;
const MAX_RECENT_NOTIFICATIONS = 500;

const userRequestTimestamps = new Map<string, number[]>();
const recentNotifiedKeys = new Set<string>();
const inFlightNotificationKeys = new Set<string>();

function loadFirebaseConfig(): FirebaseAppletConfig {
  const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  const raw = fs.readFileSync(configPath, 'utf8');
  return JSON.parse(raw) as FirebaseAppletConfig;
}

const firebaseConfig = loadFirebaseConfig();
const FIRESTORE_DB_ID = firebaseConfig.firestoreDatabaseId || '(default)';
const FIRESTORE_BASE_URL = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
  firebaseConfig.projectId,
)}/databases/${encodeURIComponent(FIRESTORE_DB_ID)}/documents`;

function sanitizeLogText(input: unknown): string {
  let msg = input instanceof Error ? input.message : String(input ?? 'Unknown error');
  if (TELEGRAM_BOT_TOKEN) {
    msg = msg.split(TELEGRAM_BOT_TOKEN).join('[REDACTED]');
  }
  if (WEBHOOK_SECRET) {
    msg = msg.split(WEBHOOK_SECRET).join('[REDACTED]');
  }
  return msg.replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]');
}

function timingSafeEqualStr(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    crypto.timingSafeEqual(bufA, bufA);
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatUzs(amount: unknown): string {
  const num = Number(amount);
  const safe = Number.isFinite(num) ? Math.round(num) : 0;
  return `${new Intl.NumberFormat('ru-RU').format(safe)} сум`;
}

function checkUserRateLimit(uid: string): boolean {
  const now = Date.now();
  const cutoff = now - RATE_LIMIT_WINDOW_MS;

  if (userRequestTimestamps.size > 1000) {
    for (const [key, list] of userRequestTimestamps.entries()) {
      const fresh = list.filter((ts) => ts > cutoff);
      if (fresh.length === 0) {
        userRequestTimestamps.delete(key);
      } else {
        userRequestTimestamps.set(key, fresh);
      }
    }
  }

  const existing = (userRequestTimestamps.get(uid) || []).filter((ts) => ts > cutoff);
  if (existing.length >= RATE_LIMIT_MAX_REQUESTS) {
    userRequestTimestamps.set(uid, existing);
    return false;
  }
  existing.push(now);
  userRequestTimestamps.set(uid, existing);
  return true;
}

function rememberNotificationKey(key: string): void {
  if (recentNotifiedKeys.has(key)) {
    recentNotifiedKeys.delete(key);
  }
  recentNotifiedKeys.add(key);
  while (recentNotifiedKeys.size > MAX_RECENT_NOTIFICATIONS) {
    const oldest = recentNotifiedKeys.values().next().value;
    if (oldest === undefined) break;
    recentNotifiedKeys.delete(oldest);
  }
}

interface VerifiedFirebaseUser {
  uid: string;
  email?: string;
  emailVerified: boolean;
}

async function verifyFirebaseBearerToken(req: Request): Promise<VerifiedFirebaseUser | null> {
  const authHeader = req.header('authorization') || '';
  if (!authHeader.toLowerCase().startsWith('bearer ')) {
    return null;
  }
  const token = authHeader.slice(7).trim();
  if (!token) {
    return null;
  }

  try {
    const {payload} = await jwtVerify(token, FIREBASE_JWKS, {
      issuer: `https://securetoken.google.com/${firebaseConfig.projectId}`,
      audience: firebaseConfig.projectId,
      algorithms: ['RS256'],
    });

    if (typeof payload.sub !== 'string' || !payload.sub.trim() || payload.sub.length > 128) {
      return null;
    }
    if (
      typeof payload.auth_time === 'number' &&
      payload.auth_time > Math.floor(Date.now() / 1000) + 300
    ) {
      return null;
    }

    return {
      uid: payload.sub,
      email: typeof payload.email === 'string' ? payload.email : undefined,
      emailVerified: payload.email_verified === true,
    };
  } catch {
    return null;
  }
}

type FirestoreRawValue = {
  stringValue?: string;
  integerValue?: string;
  doubleValue?: number;
  booleanValue?: boolean;
  timestampValue?: string;
  nullValue?: unknown;
  arrayValue?: {values?: FirestoreRawValue[]};
  mapValue?: {fields?: Record<string, FirestoreRawValue>};
};

function parseFirestoreValue(val: FirestoreRawValue | undefined): unknown {
  if (!val || typeof val !== 'object') return undefined;
  if ('stringValue' in val) return val.stringValue;
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('booleanValue' in val) return Boolean(val.booleanValue);
  if ('timestampValue' in val) return val.timestampValue;
  if ('nullValue' in val) return null;
  if ('arrayValue' in val) {
    return (val.arrayValue?.values || []).map((item) => parseFirestoreValue(item));
  }
  if ('mapValue' in val) {
    return parseFirestoreFields(val.mapValue?.fields);
  }
  return undefined;
}

function parseFirestoreFields(
  fields: Record<string, FirestoreRawValue> | undefined,
): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  if (!fields) return result;
  for (const [key, val] of Object.entries(fields)) {
    result[key] = parseFirestoreValue(val);
  }
  return result;
}

async function fetchFirestoreDocument(
  collectionPath: string,
  docId: string,
  idToken: string,
): Promise<{status: number; data?: Record<string, unknown>}> {
  const url = `${FIRESTORE_BASE_URL}/${collectionPath}/${encodeURIComponent(docId)}`;
  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${idToken}`,
    },
  });
  if (!res.ok) {
    return {status: res.status};
  }
  const json = (await res.json()) as {fields?: Record<string, FirestoreRawValue>};
  return {status: 200, data: parseFirestoreFields(json.fields)};
}

async function runFirestoreSingleFieldQuery(
  collectionId: string,
  fieldPath: string,
  value: string,
  idToken: string,
): Promise<{status: number; docs: Array<Record<string, unknown>>}> {
  const url = `${FIRESTORE_BASE_URL}:runQuery`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({
      structuredQuery: {
        from: [{collectionId}],
        where: {
          fieldFilter: {
            field: {fieldPath},
            op: 'EQUAL',
            value: {stringValue: value},
          },
        },
      },
    }),
  });

  if (!res.ok) {
    return {status: res.status, docs: []};
  }

  const rows = (await res.json()) as Array<{
    document?: {fields?: Record<string, FirestoreRawValue>};
  }>;
  const docs = rows
    .filter((row) => row.document?.fields)
    .map((row) => parseFirestoreFields(row.document?.fields));

  return {status: 200, docs};
}

async function fetchOrderForUser(
  orderNumber: string,
  uid: string,
  idToken: string,
): Promise<{status: number; order?: OrderRecord}> {
  // 1. Direct lookup if orderNumber was used as document ID
  const direct = await fetchFirestoreDocument('orders', orderNumber, idToken);
  if (direct.status === 200 && direct.data) {
    return {status: 200, order: direct.data as OrderRecord};
  }

  // 2. Query buyer's own orders (satisfies Firestore security rule buyerUid == request.auth.uid without composite index)
  const ownOrders = await runFirestoreSingleFieldQuery('orders', 'buyerUid', uid, idToken);
  if (ownOrders.status === 200) {
    const matched = ownOrders.docs.find((d) => d.orderNumber === orderNumber);
    if (matched) {
      return {status: 200, order: matched as OrderRecord};
    }
  }

  // 3. Fallback query by orderNumber (permitted for admins)
  const adminQuery = await runFirestoreSingleFieldQuery(
    'orders',
    'orderNumber',
    orderNumber,
    idToken,
  );
  if (adminQuery.status === 200 && adminQuery.docs[0]) {
    return {status: 200, order: adminQuery.docs[0] as OrderRecord};
  }

  if (ownOrders.status === 403 && adminQuery.status === 403) {
    return {status: 403};
  }
  return {status: 404};
}

async function isCallerAdmin(user: VerifiedFirebaseUser, idToken: string): Promise<boolean> {
  if (!user.emailVerified || !user.email) return false;
  if (user.email.trim().toLowerCase() === 'artemmakima@gmail.com') return true;
  const adminId = user.email
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '_');
  const res = await fetchFirestoreDocument('admins', adminId, idToken);
  return res.status === 200;
}

function formatOrderTelegramMessage(order: OrderRecord): string {
  const items = Array.isArray(order.items) ? order.items : [];
  const itemsText = items
    .map((item, idx) => {
      const title = escapeHtml(item.title || 'Товар');
      const qty = Number(item.quantity) || 1;
      const lineTotal =
        typeof item.lineTotal === 'number'
          ? item.lineTotal
          : (Number(item.price) || 0) * qty;
      return `${idx + 1}. ${title} × ${qty} — ${formatUzs(lineTotal)}`;
    })
    .join('\n');

  const paymentLabel =
    order.paymentMethod === 'card'
      ? 'Банковская карта'
      : order.paymentMethod === 'cash'
        ? 'Наличные при получении'
        : String(order.paymentMethod || 'Не указан');

  const location = [order.city, order.address].filter(Boolean).join(', ');

  return [
    '🛍 <b>Новый заказ в MyBazar!</b>',
    '',
    `📦 <b>Заказ:</b> <code>${escapeHtml(order.orderNumber || '—')}</code>`,
    `👤 <b>Покупатель:</b> ${escapeHtml(order.fullName || '—')}`,
    `📞 <b>Телефон:</b> ${escapeHtml(order.phone || '—')}`,
    `📍 <b>Адрес:</b> ${escapeHtml(location || '—')}`,
    `💳 <b>Оплата:</b> ${escapeHtml(paymentLabel)}`,
    '',
    '<b>Состав заказа:</b>',
    itemsText || '—',
    '',
    `💰 <b>Сумма:</b> ${formatUzs(order.total ?? order.subtotal ?? 0)}`,
  ].join('\n');
}

function formatListingTelegramMessage(product: ProductRecord, productId: string): string {
  const adminLink = PUBLIC_URL ? `${PUBLIC_URL}/admin` : '/admin';
  const category = product.categoryName || product.categoryId || 'Без категории';

  return [
    '🆕 <b>Новое объявление на проверке!</b>',
    '',
    `🏷 <b>Название:</b> ${escapeHtml(product.title || '—')}`,
    `💰 <b>Цена:</b> ${formatUzs(product.price ?? 0)}`,
    `📂 <b>Категория:</b> ${escapeHtml(category)}`,
    `🆔 <b>ID:</b> <code>${escapeHtml(productId)}</code>`,
    '',
    `🔗 <b>Модерация:</b> ${escapeHtml(adminLink)}`,
  ].join('\n');
}

function createTelegramBot(): {
  bot: Bot | null;
  webhookHandler: ((req: Request, res: Response) => Promise<void>) | null;
} {
  if (!TELEGRAM_BOT_TOKEN) {
    console.warn('Telegram-бот отключён: нет TELEGRAM_BOT_TOKEN');
    return {bot: null, webhookHandler: null};
  }

  if (!WEBHOOK_SECRET) {
    console.warn('Telegram webhook не настроен: нет WEBHOOK_SECRET');
  }
  if (!PUBLIC_URL) {
    console.warn('Telegram setWebhook пропущен: нет PUBLIC_URL');
  }
  if (!ADMIN_CHAT_ID) {
    console.warn('Уведомления админу отключены: нет ADMIN_CHAT_ID');
  }

  const bot = new Bot(TELEGRAM_BOT_TOKEN);

  bot.catch((err) => {
    console.error('Telegram bot error:', sanitizeLogText(err.error));
  });

  bot.command('start', async (ctx) => {
    const siteText = PUBLIC_URL ? `\nСайт магазина: ${PUBLIC_URL}` : '';
    await ctx.reply(
      `Добро пожаловать в бот уведомлений MyBazar!${siteText}\n\nИспользуйте /help, чтобы посмотреть список команд.`,
    );
  });

  bot.command('id', async (ctx) => {
    await ctx.reply(String(ctx.chat.id));
  });

  bot.command('help', async (ctx) => {
    await ctx.reply(
      [
        'Доступные команды:',
        '/start — приветствие и ссылка на сайт',
        '/shop — ссылка на каталог товаров',
        '/id — узнать ваш chat id для ADMIN_CHAT_ID',
        '/help — список команд',
      ].join('\n'),
    );
  });

  bot.command('shop', async (ctx) => {
    const catalogUrl = PUBLIC_URL ? `${PUBLIC_URL}/catalog` : '/catalog';
    await ctx.reply(`Каталог товаров MyBazar: ${catalogUrl}`);
  });

  bot.on('message:text', async (ctx) => {
    await ctx.reply('Не понимаю, напишите /help');
  });

  const adapter = webhookCallback(bot, 'express', {onTimeout: 'return'});
  const webhookHandler = async (req: Request, res: Response) => {
    await adapter(req, res);
  };

  return {bot, webhookHandler};
}

async function authenticateNotifyRequest(
  req: Request,
  res: Response,
): Promise<{uid: string; email?: string; emailVerified: boolean; idToken: string} | null> {
  const verifiedUser = await verifyFirebaseBearerToken(req);
  if (!verifiedUser) {
    res.status(401).json({error: 'Unauthorized'});
    return null;
  }

  if (!checkUserRateLimit(verifiedUser.uid)) {
    res.status(429).json({error: 'Too many requests'});
    return null;
  }

  const idToken = (req.header('authorization') || '').slice(7).trim();
  return {...verifiedUser, idToken};
}

async function dispatchAdminNotification(
  bot: Bot | null,
  dedupeKey: string,
  buildMessage: () => string,
  logLabel: string,
): Promise<{ok: true; deduplicated?: boolean; notified?: boolean}> {
  if (recentNotifiedKeys.has(dedupeKey) || inFlightNotificationKeys.has(dedupeKey)) {
    return {ok: true, deduplicated: true};
  }

  if (!bot || !ADMIN_CHAT_ID) {
    return {ok: true, notified: false};
  }

  inFlightNotificationKeys.add(dedupeKey);
  try {
    await bot.api.sendMessage(ADMIN_CHAT_ID, buildMessage(), {
      parse_mode: 'HTML',
      link_preview_options: {is_disabled: true},
    });
    rememberNotificationKey(dedupeKey);
    return {ok: true, notified: true};
  } catch (err) {
    console.error(`Telegram ${logLabel} notification error:`, sanitizeLogText(err));
    return {ok: true, notified: false};
  } finally {
    inFlightNotificationKeys.delete(dedupeKey);
  }
}

async function startServer() {
  const app = express();
  app.set('trust proxy', true);
  app.disable('x-powered-by');
  app.use(express.json({limit: '100kb'}));

  const {bot, webhookHandler} = createTelegramBot();

  app.get('/api/health', (_req, res) => {
    res.json({status: 'ok'});
  });

  app.post('/telegram/webhook', async (req, res) => {
    const headerSecret = req.header('X-Telegram-Bot-Api-Secret-Token') || '';
    if (!WEBHOOK_SECRET || !timingSafeEqualStr(headerSecret, WEBHOOK_SECRET)) {
      return res.status(401).json({error: 'Unauthorized'});
    }

    if (!webhookHandler) {
      return res.status(200).json({ok: true});
    }

    try {
      await webhookHandler(req, res);
      if (!res.headersSent) {
        res.status(200).json({ok: true});
      }
    } catch (err) {
      console.error('Telegram webhook handler error:', sanitizeLogText(err));
      if (!res.headersSent) {
        res.status(200).json({ok: true});
      }
    }
  });

  app.post('/api/notify/order', async (req, res) => {
    const authUser = await authenticateNotifyRequest(req, res);
    if (!authUser) return;

    const orderNumber =
      typeof req.body?.orderNumber === 'string' ? req.body.orderNumber.trim() : '';
    if (!orderNumber || orderNumber.length > 32) {
      return res.status(400).json({error: 'Invalid orderNumber'});
    }

    try {
      const result = await fetchOrderForUser(orderNumber, authUser.uid, authUser.idToken);
      if (result.status === 403) {
        return res.status(403).json({error: 'Forbidden'});
      }
      if (result.status !== 200 || !result.order) {
        return res.status(404).json({error: 'Order not found'});
      }

      const payload = await dispatchAdminNotification(
        bot,
        `order:${orderNumber}`,
        () => formatOrderTelegramMessage(result.order as OrderRecord),
        'order',
      );
      return res.status(200).json(payload);
    } catch (err) {
      console.error('Order notify error:', sanitizeLogText(err));
      return res.status(200).json({ok: true, notified: false});
    }
  });

  app.post('/api/notify/listing', async (req, res) => {
    const authUser = await authenticateNotifyRequest(req, res);
    if (!authUser) return;

    const productId =
      typeof req.body?.productId === 'string' ? req.body.productId.trim() : '';
    if (!productId || !/^[a-zA-Z0-9_-]{1,128}$/.test(productId)) {
      return res.status(400).json({error: 'Invalid productId'});
    }

    try {
      const docRes = await fetchFirestoreDocument('products', productId, authUser.idToken);
      if (docRes.status === 403) {
        return res.status(403).json({error: 'Forbidden'});
      }
      if (docRes.status !== 200 || !docRes.data) {
        return res.status(404).json({error: 'Product not found'});
      }

      const product = docRes.data as ProductRecord;
      if (product.sellerUid !== authUser.uid) {
        const admin = await isCallerAdmin(authUser, authUser.idToken);
        if (!admin) {
          return res.status(403).json({error: 'Forbidden'});
        }
      }

      const payload = await dispatchAdminNotification(
        bot,
        `listing:${productId}`,
        () => formatListingTelegramMessage(product, productId),
        'listing',
      );
      return res.status(200).json(payload);
    } catch (err) {
      console.error('Listing notify error:', sanitizeLogText(err));
      return res.status(200).json({ok: true, notified: false});
    }
  });

  // Legacy disk upload paths are deprecated; return clean 404 so stale listing URLs fall back cleanly
  app.get('/uploads/*', (_req, res) => {
    res.status(404).send('Not found');
  });

  if (!IS_PRODUCTION) {
    const {createServer: createViteServer} = await import('vite');
    const vite = await createViteServer({
      server: {middlewareMode: true},
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    const indexPath = path.resolve(distDir, 'index.html');
    app.use(express.static(distDir));
    app.get('*', (req, res) => {
      if (req.path.startsWith('/api/')) {
        return res.status(404).json({error: 'Not found'});
      }
      if (fs.existsSync(indexPath)) {
        res.sendFile(indexPath);
      } else {
        res.status(404).send('Приложение ещё не собрано');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`MyBazar server running on http://0.0.0.0:${PORT}`);

    if (bot && PUBLIC_URL && WEBHOOK_SECRET) {
      const webhookUrl = `${PUBLIC_URL}/telegram/webhook`;
      bot.api
        .setWebhook(webhookUrl, {secret_token: WEBHOOK_SECRET})
        .then(() => {
          console.log(`Telegram webhook set: ${webhookUrl}`);
        })
        .catch((err) => {
          console.error('Failed to set Telegram webhook:', sanitizeLogText(err));
        });
    }
  });
}

startServer().catch((err) => {
  console.error('Failed to start MyBazar server:', sanitizeLogText(err));
  process.exit(1);
});
