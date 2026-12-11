// メッセージを受けて、変換リンクと11枚目以降のメディアを投稿する処理。
// Discord.js への依存は deps（makeAttachment / downloadMedia）として外から渡すので、
// モックだけでテストできる。

import {
  extractXPostUrls,
  hasOtherUrls,
  isJapanesePost,
  buildVxUrl,
  splitMedia,
  attachmentName,
  GALLERY_LIMIT,
  ATTACHMENT_LIMIT,
} from './xlink.mjs';
import { fetchPostInfo } from './postInfo.mjs';

const NO_MENTIONS = { parse: [], repliedUser: false };

/**
 * @param {object} message Discord.js の Message 相当
 * @param {object} deps
 * @param {(media:object)=>Promise<Buffer|null>} deps.downloadMedia 失敗・容量超過時は null
 * @param {(buffer:Buffer, opts:{name:string,description:string,spoiler:boolean})=>any} deps.makeAttachment
 * @param {boolean} [deps.suppressOriginalEmbed] 元メッセージの埋め込みを消すか（既定 true）
 * @param {number} [deps.maxUrlsPerMessage] 1メッセージで変換する上限（既定 5）
 * @param {Function} [deps.fetchPostInfo] テスト用の差し替え
 * @returns {Promise<{converted:number, overflowMessages:number}>}
 */
export async function handleMessage(message, deps) {
  const {
    downloadMedia,
    makeAttachment,
    suppressOriginalEmbed = true,
    maxUrlsPerMessage = 5,
    fetchPostInfo: fetchInfo = fetchPostInfo,
  } = deps;

  if (!message?.content || message.author?.bot) {
    return { converted: 0, overflowMessages: 0 };
  }

  const urls = extractXPostUrls(message.content).slice(0, maxUrlsPerMessage);
  if (urls.length === 0) return { converted: 0, overflowMessages: 0 };

  let converted = 0;
  let overflowMessages = 0;
  let first = true;

  for (const post of urls) {
    try {
      const info = await fetchInfo(post);
      const japanese = info ? isJapanesePost(info) : null;
      const vxUrl = buildVxUrl(post, japanese);
      const content = post.spoiler ? `||${vxUrl}||` : vxUrl;

      if (first) {
        await message.reply({ content, allowedMentions: NO_MENTIONS });
        first = false;
      } else {
        await message.channel.send({ content, allowedMentions: NO_MENTIONS });
      }
      converted += 1;

      // 11枚目以降: vxtwitterのギャラリーは10枚までしか出ないため、
      // 残りを添付ファイルで10枚ずつ追加投稿する（X上限20枚なら最大1メッセージ）。
      const { total, chunks } = splitMedia(info?.media ?? []);
      for (let c = 0; c < chunks.length; c += 1) {
        const chunk = chunks[c];
        const start = GALLERY_LIMIT + c * ATTACHMENT_LIMIT + 1;
        const end = start + chunk.length - 1;
        const header = `${start}枚目以降です（${start}〜${end}枚目／全${total}枚）`;

        const files = [];
        const failedUrls = [];
        for (let i = 0; i < chunk.length; i += 1) {
          const media = chunk[i];
          const buffer = await downloadMedia(media).catch(() => null);
          if (buffer) {
            files.push(
              makeAttachment(buffer, {
                name: attachmentName(media, start - 1 + i),
                description: (media.altText ?? '').slice(0, 1024),
                spoiler: post.spoiler || Boolean(info?.sensitive),
              }),
            );
          } else {
            failedUrls.push(media.url);
          }
        }

        if (files.length > 0) {
          await message.channel.send({
            content: header,
            files,
            allowedMentions: NO_MENTIONS,
          });
          overflowMessages += 1;
        }
        if (failedUrls.length > 0) {
          // ダウンロードできない／容量超過の分は直リンクで落とさない。
          const lines = failedUrls.map((u) => (post.spoiler ? `||${u}||` : u));
          await message.channel.send({
            content: `${header}（添付できなかった分の直リンク）\n${lines.join('\n')}`,
            allowedMentions: NO_MENTIONS,
          });
          overflowMessages += 1;
        }
      }
    } catch (err) {
      console.error(`[vx] 変換に失敗しました (${post.id}):`, err);
    }
  }

  // 変換リンクを出せた場合、元のx.com埋め込みは重複するので消す。
  // 他のURLの埋め込みまで消さないよう、X以外のURLがあるときは消さない。
  // 「メッセージの管理」権限が無いサーバーでは失敗するが、変換自体は成立している。
  if (
    converted > 0 &&
    suppressOriginalEmbed &&
    !hasOtherUrls(message.content, urls) &&
    typeof message.suppressEmbeds === 'function'
  ) {
    await message.suppressEmbeds(true).catch(() => {});
  }

  return { converted, overflowMessages };
}
