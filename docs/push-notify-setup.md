# 通知(Web Push)の準備

「今日の予定」「明日の予定」のまとめを、ブラウザの通知で送るための準備です。
サーバーの作り(`app/api/push/`)と、データベース(`20261202_push_notifications.sql`)は、もうできています。
ここに書くのは、手で入れる「秘密の値」と、定期実行の設定です。

> 秘密の値は、コード、コミット、チャット、メモアプリには、書かないでください。
> 入れる場所は、Vercel の Environment Variables と、Supabase の SQL Editor(流すときだけ)です。

---

## 1. 鍵(VAPID)を作る

通知を送るための、鍵の組(公開の鍵と、秘密の鍵)です。一度だけ作ります。

1. パソコンで、ターミナル(PowerShell)を開きます。
2. 次を実行します。

   ```
   npx web-push generate-vapid-keys
   ```

3. 次のように出ます(値は、毎回ちがいます)。

   ```
   Public Key:
   BAbc...(長い文字)

   Private Key:
   xyz...(少し短い文字)
   ```

4. `Public Key` が **公開の鍵**、`Private Key` が **秘密の鍵** です。
5. 画面を閉じる前に、2で使う場所(Vercel)に入れてください。

**大事なこと**
- 鍵を作り直すと、それまでに登録したブラウザには、もう送れません(登録のやり直しが要ります)。
- 秘密の鍵が漏れたと思ったら、作り直して、入れ替えてください。

---

## 2. 合言葉(CRON_SECRET)を作る

定期実行が `/api/push/run` を呼ぶときの、合言葉です。長くて、推測できない文字にします。

PowerShell で、次を実行すると、ランダムな文字(英数字64文字)が出ます。

```
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

出た文字を、合言葉として使います。

---

## 3. Vercel に入れる環境変数

Vercel の画面で、プロジェクト → **Settings** → **Environment Variables** を開いて、次を足します。
入れる環境は、どれも **Production** と **Preview** の両方にチェックします。

| 名前 | 何の値か |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase の URL(**すでに入っているはず**。入っていれば、そのまま) |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase の service role のキー。Supabase の画面の **Project Settings → API Keys** にあります(「service_role」または「secret」のキー) |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY` | 1 で作った **公開の鍵**(Public Key) |
| `VAPID_PRIVATE_KEY` | 1 で作った **秘密の鍵**(Private Key) |
| `VAPID_SUBJECT` | 連絡先。`mailto:` の形で書きます(例: `mailto:あなたのメールアドレス`) |
| `CRON_SECRET` | 2 で作った **合言葉** |

**気をつけること**
- `SUPABASE_SERVICE_ROLE_KEY` は、データベースの決まり(RLS)を通らずに、全部を読み書きできるキーです。名前の前に `NEXT_PUBLIC_` を**付けない**でください(付けると、ブラウザに渡ってしまいます)。
- `NEXT_PUBLIC_VAPID_PUBLIC_KEY` は、公開してよい鍵です。次の画面の作業で、ブラウザでも使います。
- `VAPID_PRIVATE_KEY` と `CRON_SECRET` にも、`NEXT_PUBLIC_` を付けないでください。

### 入れたあとは、再デプロイ(Redeploy)

環境変数は、入れただけでは、今動いているアプリに反映されません。

1. Vercel の **Deployments** を開きます。
2. いちばん上の Production のデプロイの「…」から、**Redeploy** を押します。
3. 「Ready」になれば、反映されています。

---

## 4. 定期実行(Supabase の pg_cron)

5分ごとに、`https://www.gyokan.app/api/push/run` を呼ぶ設定です。
`supabase/scripts/schedule_push_cron.sql` に、手順と SQL があります。

1. Supabase の画面の **Database → Extensions** で、`pg_cron` と `pg_net` を有効にします。
2. SQL Editor で、`schedule_push_cron.sql` の「① 定期実行を作る」の部分をはりつけます。
3. `ここにCRON_SECRETを入れる` の部分だけを、2 で作った合言葉に書き換えます。
4. 「Run」を押します。
5. **そのクエリは、保存しないでください**(合言葉が、保存したクエリに残ってしまいます)。
   - なお、合言葉は、定期実行の設定(`cron.job`)の中にも残ります。これは、データベースの中だけで、アプリの利用者からは見えません。

止めたいときと、動いているかを見るときの SQL も、同じファイルに入っています。

---

## 5. 確かめる

- 本番(`VERCEL_ENV` が `production`)のときだけ、通知を送ります。
  プレビューで `/api/push/run` が呼ばれても、`{ "ok": true, "skipped": true }` を返して、何もしません。
- 定期実行の結果は、`schedule_push_cron.sql` の「③ 動いているかを見る」で見られます。
  返ってくるのは、件数だけです(`due`、`sent`、`failed`、`removed`)。
- 環境変数が足りないときは、`/api/push/...` が、足りない名前の一覧つきで、エラー(500)を返します。値は返しません。
