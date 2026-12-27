# CLAUDE.md

## 動作確認

- コードを変更し終えたら verify スキルで確かめる。

## スタイル

- Tailwind の自作クラスを作らない。見た目は、使う場所の `class` に Tailwind と daisyUI のクラスで書く。
- 色は Tailwind の標準色から選ぶ。
- `src/style.css` に足すのは、テーマの設定（daisyUI の変数やフォント）だけにする。

## コンポーネントの分け方

- `src/views` には、ルートに対応するページだけを置く。ページの状態と通信は view が持ち、ページ用の container は作らない。
- モーダルとレイアウトは、状態と通信を `src/containers` に、表示を presentational component に分ける。
- presentational component は、受け取った props を表示し、操作を emit で伝える。
- 分ける目的は、コードの読みやすさである。テストのしやすさを理由に分けない。
