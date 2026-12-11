// x.com → vxtwitter 変換bot（新規・常時稼働用）
// - x.com / twitter.com のポストURLを検知して vxtwitter.com のリンクを返信する
// - 日本語以外のポストは末尾に /ja を付けて日本語訳表示にする
// - 画像などが11枚以上あるポストは、11枚目以降を添付ファイルで追加投稿する
//   （vxtwitterのギャラリーもDiscordの添付も1メッセージ10枚までのため）

import http from 'node:http';
import { Client, GatewayIntentBits, AttachmentBuilder } from 'discord.js';
import { handleMessage } from './handler.mjs';

const TOKEN = process.env.DISCORD_TOKEN;
if (!TOKEN) {
  console.error('[エラー] 環境変数 DISCORD_TOKEN が設定されていません。起動を中止します。');
  process.exit(1);
}

const SUPPRESS_ORIGINAL = process.env.SUPPRESS_ORIGINAL_EMBED !== 'false';
const MAX_URLS = Number(process.env.MAX_URLS_PER_MESSAGE ?? 5) || 5;
// Discordの既定アップロード上限（25MB）に収める。超えた分は直リンクで案内する。
const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024;

async function downloadMedia(media) {
  const res = await fetch(media.url, {
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; Discordbot/2.0)' },
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) return null;
  const length = Number(res.headers.get('content-length') ?? 0);
  if (length > MAX_ATTACHMENT_BYTES) return null;
  const buffer = Buffer.from(await res.arrayBuffer());
  return buffer.length <= MAX_ATTACHMENT_BYTES ? buffer : null;
}

function makeAttachment(buffer, { name, description, spoiler }) {
  return new AttachmentBuilder(buffer, {
    name,
    description: description || undefined,
    spoiler,
  });
}

// Koyeb等のヘルスチェック用。Bot本体はGateway接続で常駐する。
const port = Number(process.env.PORT ?? 3000);
http
  .createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('x-vxtwitter-ja-bot is running.');
  })
  .listen(port, () => console.log(`[health] :${port} で待受中`));

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent, // Developer PortalでMessage Content IntentをONにすること
    GatewayIntentBits.DirectMessages,
  ],
});

client.once('ready', () => {
  console.log(`${client.user.tag} がログインしました。参加サーバー: ${client.guilds.cache.size}件`);
});

client.on('messageCreate', async (message) => {
  if (message.author.id === client.user?.id) return;
  try {
    await handleMessage(message, {
      downloadMedia,
      makeAttachment,
      suppressOriginalEmbed: SUPPRESS_ORIGINAL,
      maxUrlsPerMessage: MAX_URLS,
    });
  } catch (err) {
    console.error('[エラー] messageCreate の処理中にエラーが発生しました:', err);
  }
});

for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => {
    console.log(`${signal} を受け取りました。終了します。`);
    client.destroy();
    process.exit(0);
  });
}

client.login(TOKEN).catch((err) => {
  console.error('[エラー] ログインに失敗しました:', err);
  process.exit(1);
});
