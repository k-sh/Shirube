import { createApp } from './app';
import { loadEnv } from './config/env';
import { createContainer } from './container';

const env = loadEnv();
const c = createContainer(env);
c.workspace.seedDefaults();
c.agentHistory.recordStartup();
c.evals.recoverInterrupted();
c.workspace.sync(c.settings.get());
for (const w of c.workspace.placeholderWarnings()) console.warn(`[warn] ${w}`);
const generated = c.auth.ensureInitialAdmin(env.initialAdmin.username, env.initialAdmin.password);
if (generated) {
  console.log(`[init] 初期管理者を作成しました: ユーザ名=${env.initialAdmin.username} パスワード=${generated}(ログイン後に変更してください)`);
}
const stopCleanup = c.fileStore.startScheduler();
const app = createApp(c);
const server = app.listen(env.port, env.host, () => {
  console.log(
    `[server] http://${env.host}:${env.port}  knowledge=${env.knowledgeNested ? env.knowledgeBases.map((b) => `${b.name}=${b.dir}`).join(',') : env.knowledgeBases[0].dir}  runner=${c.settings.get().agent.runner}`,
  );
});

const shutdown = (): void => {
  stopCleanup();
  server.close(() => {
    c.db.close();
    process.exit(0);
  });
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
