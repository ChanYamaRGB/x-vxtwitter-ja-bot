# x-vxtwitter-ja-bot

x.com のポストURLを Discord で見やすくする、新規の常時稼働botです。

## 動作

1. チャンネルに `https://x.com/<ユーザー名>/status/<ID>`（twitter.com も可）が貼られると、
   `https://vxtwitter.com/<ユーザー名>/status/<ID>` に変換したリンクを返信します。
   元メッセージの x.com 埋め込みは、重複を避けるため消します
   （「メッセージの管理」権限がある場合。他のURLの埋め込みがあるときは消しません）。
2. ポストの言語を判定し、日本語以外のときだけ末尾に `/ja` を付けます。
   例: `https://vxtwitter.com/NASA/status/2105698284354367897/ja`（日本語訳表示）
   日本語ポストには付けません。
3. **画像などが11枚以上あるポスト**は、vxtwitterのギャラリーが10枚までしか
   表示できないため、**11枚目以降を添付ファイルで追加投稿**します。
   Discordの添付も1メッセージ10枚までなので、10枚ずつに分割します
   （Xの上限は20枚なので、追加投稿は最大1メッセージ・10枚です）。
   ダウンロードできない／25MBを超える分は、直リンクで案内して落としません。

細かい仕様:

- `<https://x.com/...>`（埋め込み抑制の書き方）は変換しません。
- `||https://x.com/...||`（スポイラー）は、変換リンクも追加画像もスポイラーで出します。
- すでに vxtwitter / fixvx のリンクは変換しません（無限ループ防止）。
- 1メッセージに複数のURLがある場合は最大5件まで変換します（環境変数で変更可）。
- 言語とメディア数は `api.vxtwitter.com` で取得し、失敗したら `api.fxtwitter.com` を
  使います。どちらも取れないときは、素の vxtwitter リンクだけを投稿します。
- 引用ポスト側のメディアは数えません（本体ポストのメディアのみ対象）。

## セットアップ

### 1. Discordアプリを作る

1. [Discord Developer Portal](https://discord.com/developers/applications) で
   「New Application」を作成します。
2. 左メニュー「Bot」で「Add Bot」し、トークンを発行して控えます
   （トークンは誰にも見せないでください。チャットにも貼らないでください）。
3. 同じ「Bot」画面の **Message Content Intent** を ON にします（必須。
   これが無いとメッセージ本文が読めず、URLを検知できません）。
4. 左メニュー「OAuth2 → URL Generator」で `bot` スコープを選び、
   次の権限にチェックして招待URLを作り、サーバーへ招待します。
   - View Channel（チャンネルを見る）
   - Send Messages（メッセージを送信）
   - Embed Links（埋め込みリンク）
   - Attach Files（ファイルを添付）
   - Read Message History（メッセージ履歴を読む）
   - Manage Messages（メッセージの管理）… 元の埋め込みを消すため
   権限の数値は `125952` なので、次の形のURLでも招待できます
   （`CLIENT_ID` はアプリの Application ID に置き換えてください）。

   ```
   https://discord.com/oauth2/authorize?client_id=CLIENT_ID&permissions=125952&scope=bot
   ```

### 2. 常時稼働させる（Koyeb）

ponde-uni と同じく Koyeb で常駐させる想定です。

1. このフォルダを GitHub リポジトリに push します。
2. Koyeb で「Create Service → GitHub」からそのリポジトリを選び、
   Dockerfile でビルドする設定にします（同梱の `Dockerfile` が使われます）。
3. 環境変数に `DISCORD_TOKEN`（手順1のトークン）を設定します。
   任意で `SUPPRESS_ORIGINAL_EMBED=false`（元の埋め込みを消さない）、
   `MAX_URLS_PER_MESSAGE`（変換上限）も設定できます。
4. デプロイ後、ログに「〜がログインしました」と出れば稼働中です。
   ヘルスチェック用に `PORT`（既定3000）で簡単な応答も返します。

### ローカルで動かす場合

```bash
npm ci
DISCORD_TOKEN=（トークン） npm start
```

## テスト

```bash
npm test
```

URL抽出・言語判定・`/ja` 付与・11枚目以降の分割投稿をモックで検証します。

## ファイル構成

- `src/main.mjs` … 起動・Gateway接続・ヘルスチェック
- `src/handler.mjs` … メッセージ処理（変換返信＋11枚目以降の追加投稿）
- `src/xlink.mjs` … URL抽出・言語判定・URL組み立て・メディア分割
- `src/postInfo.mjs` … 言語／メディア数の取得（vxtwitter API → fxtwitter API）
- `test/xlink.test.mjs` … 単体テスト
