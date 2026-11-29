-- 通知(Web Push)の定期実行: 5分ごとに https://www.gyokan.app/api/push/run を呼ぶ。
-- Supabase の SQL Editor で、祐さんが流す。(手順: docs/push-notify-setup.md の 4)
--
-- ■ 前もって: 拡張機能を有効にする
--   Supabase の画面の Database → Extensions で、pg_cron と pg_net を探して、有効にする。
--   (画面で有効にするのが確実。SQL で有効にするなら、次の2行でもよい:
--      create extension if not exists pg_cron;
--      create extension if not exists pg_net;
--   )
--
-- ■ 合言葉(CRON_SECRET)
--   下の「ここにCRON_SECRETを入れる」だけを、Vercel に入れた CRON_SECRET と同じ値に、
--   SQL Editor の中で書き換えてから流す。書き換えたクエリは、保存しない。
--   このファイルには、本物の値を書かない。
--   (流したあと、合言葉は cron.job の command の中に残る。データベースの中だけで、
--    アプリの利用者からは見えない。合言葉を変えたときは、① をもう一度流す。)
--
-- ■ www を付ける
--   https://gyokan.app/ だと www への転送が起き、そのときに Authorization の
--   ヘッダーが落ちるおそれがあるため、www 付きの URL を使う。


-- ═════════════════════════════════════════════════════════════════════════════
-- ① 定期実行を作る(何度流しても、同じ名前のジョブは1つだけになる)
-- ═════════════════════════════════════════════════════════════════════════════
select cron.unschedule(jobid) from cron.job where jobname = 'gyokan-push-run';

select cron.schedule(
  'gyokan-push-run',
  '*/5 * * * *',
  $job$
  select net.http_post(
    url := 'https://www.gyokan.app/api/push/run',
    headers := jsonb_build_object(
      'Authorization', 'Bearer ここにCRON_SECRETを入れる',
      'Content-Type', 'application/json'
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 30000
  );
  $job$
);

-- 作れたかを見る(1行出れば、できている。active が true なら動く)
select jobid, jobname, schedule, active from cron.job where jobname = 'gyokan-push-run';


-- ═════════════════════════════════════════════════════════════════════════════
-- ② 止める(止めたいときだけ。コメントを外して流す)
-- ═════════════════════════════════════════════════════════════════════════════
-- select cron.unschedule('gyokan-push-run');


-- ═════════════════════════════════════════════════════════════════════════════
-- ③ 動いているかを見る(読むだけ)
-- ═════════════════════════════════════════════════════════════════════════════
-- 定期実行の、直近10回の結果(status が succeeded なら、呼び出しの SQL は動いている)
select d.status, d.return_message, d.start_time, d.end_time
  from cron.job_run_details d
  join cron.job j on j.jobid = d.jobid
 where j.jobname = 'gyokan-push-run'
 order by d.start_time desc
 limit 10;

-- サーバーからの返事の、直近10件(pg_net は、数時間分だけ残す)
--   status_code 200 で、content に {"ok":true,"due":…,"sent":…} が出れば、送る処理が動いている。
--   401 なら合言葉がちがう。500 なら Vercel の環境変数を確かめる。
select r.id, r.status_code, left(r.content, 200) as content, r.timed_out, r.error_msg, r.created
  from net._http_response r
 order by r.created desc
 limit 10;
