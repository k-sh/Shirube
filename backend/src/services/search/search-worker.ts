/**
 * 検索スレッドの入口(検索は Worker スレッドで動かし、API の応答を止めない)。条件を workerData で受け取り、
 * 一致したファイルと途中の件数を親へ送り、最後に打ち切りの理由と件数を送る。
 * 別スレッドで動くためカバレッジの計測対象外(処理は search-core にあり、単体テストで検証する)
 */
import { parentPort, workerData } from 'node:worker_threads';
import { runSearch, type SearchWorkerData } from './search-core';

const data = workerData as SearchWorkerData;
const port = parentPort as NonNullable<typeof parentPort>;
const done = runSearch(
  data.root,
  data.params,
  data.rules,
  data.limits,
  (hit, stats) => port.postMessage(hit ? { type: 'file', hit, stats } : { type: 'progress', stats }),
  Date.now,
  data.prefix,
);
port.postMessage({ type: 'done', done });
