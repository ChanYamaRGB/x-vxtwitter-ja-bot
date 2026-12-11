import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  extractXPostUrls,
  hasOtherUrls,
  isJapanesePost,
  buildVxUrl,
  splitMedia,
} from '../src/xlink.mjs';
import { handleMessage } from '../src/handler.mjs';

test('x.com / twitter.com のポストURLを抽出する', () => {
  const urls = extractXPostUrls(
    '見て https://x.com/NASA/status/2105698284354367897?s=20 と https://twitter.com/jack/status/20',
  );
  assert.equal(urls.length, 2);
  assert.deepEqual(
    urls.map((u) => [u.user, u.id]),
    [
      ['NASA', '2105698284354367897'],
      ['jack', '20'],
    ],
  );
});

test('/photo/1 付き・mobile・www も拾い、重複はまとめる', () => {
  const urls = extractXPostUrls(
    'https://mobile.twitter.com/a/status/123456789/photo/1 https://www.x.com/a/status/123456789',
  );
  assert.equal(urls.length, 1);
  assert.equal(urls[0].id, '123456789');
});

test('<URL>（埋め込み抑制）は変換せず、||URL|| はスポイラーとして返す', () => {
  assert.equal(extractXPostUrls('<https://x.com/a/status/123456789>').length, 0);
  const [spoiler] = extractXPostUrls('||https://x.com/a/status/123456789||');
  assert.equal(spoiler.spoiler, true);
});

test('すでにvxtwitterのURLは対象にしない', () => {
  assert.equal(extractXPostUrls('https://vxtwitter.com/a/status/123456789').length, 0);
});

test('言語判定: lang優先、undはかなで推定、判定不能はnull', () => {
  assert.equal(isJapanesePost({ lang: 'ja', text: 'hello' }), true);
  assert.equal(isJapanesePost({ lang: 'en', text: 'こんにちは' }), false);
  assert.equal(isJapanesePost({ lang: 'und', text: 'これはテストです' }), true);
  assert.equal(isJapanesePost({ lang: 'und', text: 'just a photo' }), false);
  assert.equal(isJapanesePost({ lang: 'und', text: '' }), null);
  assert.equal(isJapanesePost({}), null);
});

test('日本語以外だけ /ja を付ける', () => {
  const post = { user: 'NASA', id: '2105698284354367897' };
  assert.equal(buildVxUrl(post, false), 'https://vxtwitter.com/NASA/status/2105698284354367897/ja');
  assert.equal(buildVxUrl(post, true), 'https://vxtwitter.com/NASA/status/2105698284354367897');
  assert.equal(buildVxUrl(post, null), 'https://vxtwitter.com/NASA/status/2105698284354367897');
});

test('11枚以上は11枚目以降を10枚ずつに分割する', () => {
  const media = Array.from({ length: 20 }, (_, i) => ({
    url: `https://pbs.twimg.com/media/${i}.jpg`,
    type: 'image',
  }));
  const { total, overflow, chunks } = splitMedia(media);
  assert.equal(total, 20);
  assert.equal(overflow.length, 10);
  assert.equal(chunks.length, 1);
  assert.equal(chunks[0][0].url, 'https://pbs.twimg.com/media/10.jpg');

  assert.equal(splitMedia(media.slice(0, 10)).chunks.length, 0);
  assert.equal(splitMedia(media.slice(0, 11)).chunks[0].length, 1);
});

test('X以外のURLがあるときは埋め込み抑制の対象にしない', () => {
  const content = 'https://x.com/a/status/123456789 https://example.com/';
  assert.equal(hasOtherUrls(content, extractXPostUrls(content)), true);
  const only = 'https://x.com/a/status/123456789';
  assert.equal(hasOtherUrls(only, extractXPostUrls(only)), false);
});

// --- ハンドラのモックテスト ---

function mockMessage(content) {
  const sent = [];
  const message = {
    content,
    author: { id: 'user1', bot: false },
    reply: async (payload) => sent.push({ via: 'reply', ...payload }),
    channel: { send: async (payload) => sent.push({ via: 'send', ...payload }) },
    suppressEmbeds: async () => sent.push({ via: 'suppress' }),
  };
  return { message, sent };
}

const deps = (info) => ({
  fetchPostInfo: async () => info,
  downloadMedia: async () => Buffer.from('img'),
  makeAttachment: (buffer, opts) => ({ buffer, ...opts }),
});

test('英語ポスト（画像11枚）: /ja付きリンク＋11枚目を添付で追加投稿する', async () => {
  const media = Array.from({ length: 11 }, (_, i) => ({
    url: `https://pbs.twimg.com/media/img${i}.jpg`,
    type: 'image',
    altText: `alt${i}`,
  }));
  const { message, sent } = mockMessage('https://x.com/dinkin_flickaa/status/2120946118267732158');
  const result = await handleMessage(
    message,
    deps({ lang: 'en', text: 'Big update', media, sensitive: false }),
  );
  assert.equal(result.converted, 1);
  assert.equal(sent[0].content, 'https://vxtwitter.com/dinkin_flickaa/status/2120946118267732158/ja');
  assert.match(sent[1].content, /11枚目以降です（11〜11枚目／全11枚）/);
  assert.equal(sent[1].files.length, 1);
  assert.equal(sent[1].files[0].name, 'img10.jpg');
  assert.equal(sent.at(-1).via, 'suppress');
});

test('日本語ポスト（画像4枚）: /jaなし、追加投稿なし', async () => {
  const media = Array.from({ length: 4 }, (_, i) => ({
    url: `https://pbs.twimg.com/media/j${i}.jpg`,
    type: 'image',
  }));
  const { message, sent } = mockMessage('https://x.com/someone/status/1234567890123');
  await handleMessage(message, deps({ lang: 'ja', text: 'お知らせです', media, sensitive: false }));
  assert.equal(sent[0].content, 'https://vxtwitter.com/someone/status/1234567890123');
  assert.equal(sent.filter((s) => s.files).length, 0);
});

test('添付に失敗した分は直リンクで案内する', async () => {
  const media = Array.from({ length: 12 }, (_, i) => ({
    url: `https://pbs.twimg.com/media/f${i}.jpg`,
    type: 'image',
  }));
  const { message, sent } = mockMessage('https://x.com/a/status/1234567890123');
  await handleMessage(message, {
    fetchPostInfo: async () => ({ lang: 'en', text: 'hi', media, sensitive: false }),
    downloadMedia: async () => null,
    makeAttachment: () => {
      throw new Error('呼ばれないはず');
    },
  });
  const fallback = sent.find((s) => s.content?.includes('直リンク'));
  assert.ok(fallback);
  assert.match(fallback.content, /f10\.jpg/);
  assert.match(fallback.content, /f11\.jpg/);
});

test('BotのメッセージとURLなしは無視する', async () => {
  const { message, sent } = mockMessage('https://x.com/a/status/1234567890123');
  message.author.bot = true;
  assert.equal((await handleMessage(message, deps(null))).converted, 0);
  const plain = mockMessage('ただの文章です');
  assert.equal((await handleMessage(plain.message, deps(null))).converted, 0);
  assert.equal(sent.length + plain.sent.length, 0);
});
