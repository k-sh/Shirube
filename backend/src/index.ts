import { createApp } from './app';
import { loadEnv } from './config/env';
import { createContainer } from './container';

const env = loadEnv();
const c = createContainer(env);
c.workspace.seedDefaults();
const migrated = c.workspace.migrateKnowledgeRoot();
if (migrated.length > 0) {
  console.log(`[migrate] 廃止した {{KNOWLEDGE_ROOT}} を {{KNOWLEDGE_DIR<番号>}} に書き換えました: ${migrated.join(', ')}`);
  c.repos.audit.log(null, 'knowledge_root_migrated', { files: migrated });
}
c.agentHistory.recordStartup();
c.evals.recoverInterrupted();
for (const v of env.ignoredVars) {
  console.warn(`[warn] ${v} は使われません(無視します)。KNOWLEDGE_DIR<番号>・KNOWLEDGE_NAME<番号> で指定してください`);
}
c.workspace.sync(c.settings.get());
for (const w of c.workspace.placeholderWarnings()) console.warn(`[warn] ${w}`);
const generated = c.auth.ensureInitialAdmin(env.initialAdmin.username, env.initialAdmin.password);
if (generated) {
  console.log(`[init] 初期管理者を作成しました: ユーザ名=${env.initialAdmin.username} パスワード=${generated}(ログイン後に変更してください)`);
}
const stopCleanup = c.fileStore.startScheduler();
const stopAutoProposals = c.autoProposals.startScheduler();
const app = createApp(c);
const server = app.listen(env.port, env.host, () => {
  console.log(
    `[server] http://${env.host}:${env.port}  knowledge=${env.knowledgeBases.map((b) => `${b.name}=${b.dir}`).join(',')}  runner=${c.settings.get().agent.runner}`,
  );
});

const shutdown = (): void => {
  stopCleanup();
  stopAutoProposals();
  server.close(() => {
    c.db.close();
    process.exit(0);
  });
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
