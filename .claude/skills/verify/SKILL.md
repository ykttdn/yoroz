---
name: verify
description: このリポジトリのアプリを起動し、lint・テスト・ビルドと、ブラウザや API での動作確認を行う手順。変更が動くことを確かめるとき、アプリの起動やテストの実行を頼まれたときに使う。
---

# 起動・テスト・動作確認

Vue の SPA（`src/`）と Hono の API（`worker/`）を、1 つの Cloudflare Worker として動かしている。開発サーバー 1 つで両方が動く。

## 1. lint・テスト・ビルド

CI（`.github/workflows/ci.yml`）と同じ 3 つを実行する。どれも数秒で終わり、開発サーバーもログインも要らない。

```sh
npm run lint
npm test
npm run build
```

- 型検査は `npm run build` の中の `vue-tsc -b` だけが行う。lint とテストが通っても、型エラーは残りうる。
- テストだけを絞るときは次のようにする。

```sh
npx vitest run --project worker      # worker/ のテスト（Workers ランタイムとテスト用の D1）
npx vitest run --project app         # src/ のテスト（happy-dom と msw）
npx vitest run src/router.test.ts    # ファイルを指定
```

テスト用の D1 には、マイグレーションが自動で適用される。ローカルの D1 のデータは使われず、変わらない。

## 2. 開発サーバー

まず、すでに動いているかを確かめる。

```sh
lsof -nP -iTCP:5173 -sTCP:LISTEN
curl -s -w '\n%{http_code}\n' http://localhost:5173/api/me
```

- 未ログインの `curl` には、`{"error":"Unauthorized"}` と 401 が返るのが正しい。Worker まで届いていることがわかる。
- 動いていなければ、`npm run dev` で起動する。ポートは 5173 でなければならない。Google の OAuth に登録したリダイレクト先が `http://localhost:5173/auth/google` だからである。

起動には `.dev.vars` が要る。ないときは、`.dev.vars.example` をもとに作るようユーザーに頼む。秘密の値が入っているので、中身は読まない。

## 3. ローカルの D1

次のコマンドは読み取りだけを行う。`--local` を付けないと本番の D1 が対象になるので、必ず付ける。

```sh
DB=$(node -p "require('./package.json').config.d1DatabaseId")
npx cf d1 migrations list "$DB" --local    # 未適用のマイグレーション。[] ならすべて適用済み
npx cf d1 raw "$DB" --local --sql="SELECT count(*) FROM transactions"
```

次の 2 つはデータを変えるので、必要なときだけ、ユーザーに確認してから実行する。

- `npm run db:migrate:local`: 未適用のマイグレーションを適用する。
- `npm run db:seed:local`: 最初のユーザーのデータを**すべて消して**、確認用のデータに入れ替える。ユーザーの行が要るので、先に一度ログインしておく。

## 4. ブラウザでの確認

Chrome で `http://localhost:5173/finances` を開く。

- `/login` に移ったら、未ログインである。Google でのログインはユーザーに頼む。
- 画面は `/`（ホーム）、`/finances`（家計簿）、`/login` の 3 つである。月は `/finances?month=2026-12` のように指定する。
- seed のデータには、長いメモ、改行を含むメモ、月の境界の明細など、表示が崩れやすいものが入っている。
- 変更した箇所を実際に操作し、スクリーンショットとコンソールのエラーを確かめる。モーダルは Escape で閉じられる。

### 狭い幅の表示

レイアウトは Tailwind の `md`（768px）で切り替わる。狭い幅は、開いているページに次の iframe を重ねて確かめる。

```js
const frame = document.createElement('iframe')
frame.id = 'narrow-preview'
frame.src = '/finances'
// 枠線を付けると、その分だけ中の幅が 390px より狭くなる
frame.style.cssText = 'position:fixed;top:0;left:0;width:390px;height:800px;z-index:9999;background:white;border:0'
document.body.append(frame)
```

見終わったら `document.getElementById('narrow-preview').remove()` で消す。

### API

セッションの Cookie は HttpOnly なので、ログインが要る API は、ログイン済みのページの中で `fetch` を実行して確かめる。

```js
const created = await fetch('/api/finances/transactions', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ occurredAt: '2001-01-01T00:00:00.000Z', kind: 'expense', amount: 1, pointAmount: 0, categoryId: null, walletId: null, memo: 'verify-test' }),
})
const { id } = await created.json()
const listed = await (await fetch('/api/finances/transactions?month=2001-01')).json()
const deleted = await fetch(`/api/finances/transactions/${id}`, { method: 'DELETE' })
;({ created: created.status, listed: listed.length, deleted: deleted.status })
// { created: 201, listed: 1, deleted: 204 }
```

書き込みはローカルの D1 に残る。確認のために作ったデータは消し、もとからあるデータは変えない。

## 5. 報告

実行したコマンドとその結果、画面で確かめたことを書く。ログインできないなどの理由で確かめられなかったことがあれば、それも書く。
