'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { BrandLogo } from '@/components/brand-logo';
import { useI18n } from '@/components/i18n-provider';

interface StatusInfo {
  installed: boolean;
  initialized: boolean;
  node: string;
  platform: string;
  inDocker: boolean;
  cwd: string;
  dataDir: string;
  installConfigPath: string;
  dataDirWritable: boolean;
  hostPort: number;
  basePath: string;
  appUrl: string;
  current: {
    db: { host: string; port: number; database: string; user: string; password: string; timezone: string };
    redis: { host: string; port: number; password: string; prefix: string };
    app: { containerName: string; basePath: string; hostPort: number; appUrl: string } | null;
  };
}

interface Artifacts {
  envFile: string;
  dockerCompose: string;
  nginxExample: string;
  readme: string;
}

const STEPS = ['环境检查', '数据库', '缓存 Redis', '部署参数', '管理员账号', '完成'];

function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span className="block text-sm font-medium text-slate-700 mb-1">{label}</span>
      {children}
      {hint && <span className="block text-[11px] text-slate-400 mt-1">{hint}</span>}
    </label>
  );
}

const inputCls =
  'w-full px-3 py-2 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500';

export default function SetupPage() {
  const router = useRouter();
  const { t, tApi } = useI18n();
  const [step, setStep] = useState(0);
  const [status, setStatus] = useState<StatusInfo | null>(null);
  const [statusErr, setStatusErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [db, setDb] = useState({
    host: '',
    port: 3306,
    database: 'waachat',
    user: 'waachat',
    password: '',
    timezone: '+08:00',
  });
  const [redis, setRedis] = useState({ host: '', port: 6379, password: '', prefix: 'waachat:' });
  const [app, setApp] = useState({
    appUrl: '',
    basePath: '',
    containerName: 'app-waachat',
    hostPort: 3003,
    useBundledDatabase: true,
    useBundledRedis: true,
  });
  const [admin, setAdmin] = useState({ username: 'admin', displayName: '超级管理员', password: '' });
  const [secrets, setSecrets] = useState({ masterKey: '', sessionSecret: '' });
  const [artifacts, setArtifacts] = useState<Artifacts | null>(null);

  const loadStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/install/status');
      const j = (await res.json()) as { ok: boolean; error?: string; data?: StatusInfo };
      if (!j.ok || !j.data) throw new Error(j.error ? tApi(j.error) : t('读取环境信息失败'));
      setStatus(j.data);
      setDb((p) => ({
        ...p,
        host: p.host || j.data!.current.db.host,
        port: p.port || j.data!.current.db.port,
        database: p.database || j.data!.current.db.database,
        user: p.user || j.data!.current.db.user,
        timezone: p.timezone || j.data!.current.db.timezone,
      }));
      setRedis((p) => ({
        ...p,
        host: p.host || j.data!.current.redis.host,
        port: p.port || j.data!.current.redis.port,
        prefix: p.prefix || j.data!.current.redis.prefix,
      }));
      setApp((p) => ({
        ...p,
        appUrl: p.appUrl || j.data!.appUrl,
        basePath: p.basePath || j.data!.basePath,
        hostPort: p.hostPort || j.data!.hostPort,
        containerName: p.containerName || j.data!.current.app?.containerName || 'app-waachat',
      }));
    } catch (err) {
      setStatusErr(err instanceof Error ? err.message : t('读取环境信息失败'));
    }
  }, [t, tApi]);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  const testConnection = async (type: 'db' | 'redis') => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const payload =
        type === 'db'
          ? { type, ...db, createDatabase: true }
          : { type, host: redis.host, port: redis.port, password: redis.password, prefix: redis.prefix };
      const res = await fetch('/api/install/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const j = (await res.json()) as { ok: boolean; error?: string; data?: { message?: string } };
      if (!j.ok) throw new Error(j.error ? tApi(j.error) : t('连接失败'));
      setNotice(j.data?.message ? tApi(j.data.message) : t('连接正常'));
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : t('连接失败'));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const applyInstall = async () => {
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/install/apply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ db, redis, app, secrets, admin }),
      });
      const j = (await res.json()) as { ok: boolean; error?: string; data?: { artifacts: Artifacts } };
      if (!j.ok) throw new Error(j.error ? tApi(j.error) : t('安装失败'));
      setArtifacts(j.data?.artifacts ?? null);
      setStep(5);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('安装失败'));
    } finally {
      setBusy(false);
    }
  };

  const download = (format: 'env' | 'compose' | 'nginx' | 'readme') => {
    window.open(`/api/install/artifacts?format=${format}`, '_blank');
  };

  if (status?.initialized) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 p-4">
        <div className="w-full max-w-md bg-white rounded-2xl shadow-sm border border-slate-200 p-8 text-center">
          <BrandLogo size={48} className="mx-auto rounded-xl" />
          <h1 className="text-xl font-bold text-slate-900 mt-4">{t('系统已完成安装')}</h1>
          <p className="text-xs text-slate-500 mt-2">{t('安装向导只在第一次部署时开放。')}</p>
          <button
            onClick={() => router.push('/login')}
            className="mt-6 w-full py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-medium text-sm"
          >
            {t('去登录')}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 py-8 px-4">
      <div className="max-w-3xl mx-auto">
        {/* Header */}
        <div className="flex items-center gap-3 mb-6">
          <BrandLogo size={44} className="rounded-xl" />
          <div>
            <h1 className="text-xl font-bold text-slate-900">{t('安装 WaaChat')}</h1>
            <p className="text-xs text-slate-500">{t('开源多租户实时客服中心 · 一次性向导，5 步搞定')}</p>
          </div>
        </div>

        {/* Steps */}
        <div className="flex items-center gap-1 mb-6 overflow-x-auto">
          {STEPS.map((s, i) => (
            <div key={s} className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => i < step && setStep(i)}
                disabled={i > step}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap ${
                  i === step
                    ? 'bg-blue-600 text-white'
                    : i < step
                      ? 'bg-white text-blue-600 border border-blue-200'
                      : 'bg-white text-slate-400 border border-slate-200'
                }`}
              >
                {i + 1}. {t(s)}
              </button>
              {i < STEPS.length - 1 && <span className="text-slate-300 text-xs">›</span>}
            </div>
          ))}
        </div>

        <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-6 space-y-5">
          {error && <div className="text-sm text-red-600 bg-red-50 px-3 py-2 rounded-lg">{error}</div>}
          {notice && !error && (
            <div className="text-sm text-emerald-700 bg-emerald-50 px-3 py-2 rounded-lg">{notice}</div>
          )}

          {/* ── Step 0: 环境检查 ── */}
          {step === 0 && (
            <div className="space-y-4">
              <h2 className="font-semibold text-slate-900">{t('环境检查')}</h2>
              {statusErr && <div className="text-sm text-amber-700 bg-amber-50 px-3 py-2 rounded-lg">{statusErr}</div>}
              {status ? (
                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 text-xs">
                  <Row k={t('Node 版本')} v={status.node} />
                  <Row k={t('运行平台')} v={`${status.platform}${status.inDocker ? t('（容器内）') : ''}`} />
                  <Row k={t('工作目录')} v={status.cwd} />
                  <Row
                    k={t('数据目录')}
                    v={`${status.dataDir}${status.dataDirWritable ? t('（可写 ✓）') : t('（不可写 ✗）')}`}
                  />
                  <Row k={t('安装配置文件')} v={status.installConfigPath} />
                  <Row k={t('当前服务端口')} v={String(status.hostPort)} />
                  <Row k={t('当前子路径')} v={status.basePath || t('（根路径）')} />
                  <Row k={t('已安装')} v={status.installed ? t('是') : t('否')} />
                </dl>
              ) : (
                <div className="text-xs text-slate-400">{t('读取中…')}</div>
              )}
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 text-xs text-slate-600 space-y-1.5">
                <p className="font-medium text-slate-700">{t('接下来会发生什么？')}</p>
                <p>
                  {t('· 向导会创建数据库')} <code className="bg-white px-1 rounded">{db.database}</code>{' '}
                  {t('与全部表结构；')}
                </p>
                <p>
                  {t('· 连接参数与密钥写入')} <code className="bg-white px-1 rounded">data/install.json</code>
                  {t('（权限 600）；')}
                </p>
                <p>
                  {t('· 生成可直接使用的')} <code className="bg-white px-1 rounded">docker-compose.yml</code> {t('与')}{' '}
                  <code className="bg-white px-1 rounded">.env</code>
                  {t('。')}
                </p>
              </div>
              <NextBtn onClick={() => setStep(1)} disabled={!status} label={t('开始配置数据库')} />
            </div>
          )}

          {/* ── Step 1: 数据库 ── */}
          {step === 1 && (
            <div className="space-y-4">
              <h2 className="font-semibold text-slate-900">{t('数据库（MySQL 8+）')}</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Field label={t('地址')}>
                  <input
                    className={inputCls}
                    value={db.host}
                    onChange={(e) => setDb({ ...db, host: e.target.value })}
                    placeholder={t('127.0.0.1 或 mysql')}
                  />
                </Field>
                <Field label={t('端口')}>
                  <input type="number" className={inputCls} value={db.port} onChange={(e) => setDb({ ...db, port: Number(e.target.value) })} />
                </Field>
                <Field label={t('数据库名')} hint={t('不存在会自动创建（utf8mb4）')}>
                  <input className={inputCls} value={db.database} onChange={(e) => setDb({ ...db, database: e.target.value })} />
                </Field>
                <Field label={t('用户名')}>
                  <input className={inputCls} value={db.user} onChange={(e) => setDb({ ...db, user: e.target.value })} />
                </Field>
                <Field label={t('密码')}>
                  <input type="password" className={inputCls} value={db.password} onChange={(e) => setDb({ ...db, password: e.target.value })} />
                </Field>
                <Field label={t('时区')} hint={t('建议 +08:00，与业务时间口径一致')}>
                  <input className={inputCls} value={db.timezone} onChange={(e) => setDb({ ...db, timezone: e.target.value })} />
                </Field>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    const okd = await testConnection('db');
                    if (okd) setStep(2);
                  }}
                  className="px-4 py-2 rounded-lg bg-slate-800 text-white text-sm font-medium disabled:opacity-50"
                >
                  {busy ? t('测试中…') : t('测试连接并创建数据库')}
                </button>
                <button type="button" onClick={() => setStep(0)} className="px-3 py-2 text-sm text-slate-500 hover:text-slate-700">
                  {t('上一步')}
                </button>
              </div>
            </div>
          )}

          {/* ── Step 2: Redis ── */}
          {step === 2 && (
            <div className="space-y-4">
              <h2 className="font-semibold text-slate-900">{t('缓存 / 实时通道（Redis 7+）')}</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Field label={t('地址')}>
                  <input
                    className={inputCls}
                    value={redis.host}
                    onChange={(e) => setRedis({ ...redis, host: e.target.value })}
                    placeholder={t('127.0.0.1 或 redis')}
                  />
                </Field>
                <Field label={t('端口')}>
                  <input type="number" className={inputCls} value={redis.port} onChange={(e) => setRedis({ ...redis, port: Number(e.target.value) })} />
                </Field>
                <Field label={t('密码')} hint={t('没有密码就留空')}>
                  <input type="password" className={inputCls} value={redis.password} onChange={(e) => setRedis({ ...redis, password: e.target.value })} />
                </Field>
                <Field label={t('键前缀')} hint={t('与同机其它系统隔离')}>
                  <input className={inputCls} value={redis.prefix} onChange={(e) => setRedis({ ...redis, prefix: e.target.value })} />
                </Field>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    const okr = await testConnection('redis');
                    if (okr) setStep(3);
                  }}
                  className="px-4 py-2 rounded-lg bg-slate-800 text-white text-sm font-medium disabled:opacity-50"
                >
                  {busy ? t('测试中…') : t('测试连接')}
                </button>
                <button type="button" onClick={() => setStep(1)} className="px-3 py-2 text-sm text-slate-500 hover:text-slate-700">
                  {t('上一步')}
                </button>
              </div>
            </div>
          )}

          {/* ── Step 3: 部署参数 ── */}
          {step === 3 && (
            <div className="space-y-4">
              <h2 className="font-semibold text-slate-900">{t('部署参数')}</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Field label={t('Docker 容器名')}>
                  <input className={inputCls} value={app.containerName} onChange={(e) => setApp({ ...app, containerName: e.target.value })} />
                </Field>
                <Field label={t('宿主机端口')}>
                  <input type="number" className={inputCls} value={app.hostPort} onChange={(e) => setApp({ ...app, hostPort: Number(e.target.value) })} />
                </Field>
                <Field label={t('子路径前缀')} hint={t('根路径部署留空；挂到 https://你的域名/waachat 就填 /waachat')}>
                  <input className={inputCls} value={app.basePath} onChange={(e) => setApp({ ...app, basePath: e.target.value })} placeholder="/waachat" />
                </Field>
                <Field label={t('对外访问地址')} hint={t('浏览器能打开的地址（含子路径）')}>
                  <input className={inputCls} value={app.appUrl} onChange={(e) => setApp({ ...app, appUrl: e.target.value })} placeholder="https://support.example.com/waachat" />
                </Field>
              </div>
              <div className="space-y-2 rounded-xl bg-slate-50 border border-slate-200 p-4">
                <label className="flex items-center gap-2 text-sm text-slate-700">
                  <input type="checkbox" checked={app.useBundledDatabase} onChange={(e) => setApp({ ...app, useBundledDatabase: e.target.checked })} className="w-3.5 h-3.5 accent-blue-600" />
                  {t('生成的 compose 内置 MySQL 容器（取消勾选 = 复用已有数据库）')}
                </label>
                <label className="flex items-center gap-2 text-sm text-slate-700">
                  <input type="checkbox" checked={app.useBundledRedis} onChange={(e) => setApp({ ...app, useBundledRedis: e.target.checked })} className="w-3.5 h-3.5 accent-blue-600" />
                  {t('生成的 compose 内置 Redis 容器（取消勾选 = 复用已有 Redis）')}
                </label>
              </div>
              <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-[11px] text-amber-900">
                {t('⚠️')} <b>{t('子路径与端口在镜像构建期生效')}</b>
                {t('：这里填的值会写进配置与 compose，但如果你已经跑着旧镜像，需要')}
                <code className="bg-white px-1 rounded mx-1">docker compose up -d --build</code> {t('重新构建后才会真正生效。')}
              </div>
              <div className="flex items-center gap-2">
                <NextBtn onClick={() => setStep(4)} label={t('下一步：创建管理员')} />
                <button type="button" onClick={() => setStep(2)} className="px-3 py-2 text-sm text-slate-500 hover:text-slate-700">
                  {t('上一步')}
                </button>
              </div>
            </div>
          )}

          {/* ── Step 4: 管理员 ── */}
          {step === 4 && (
            <div className="space-y-4">
              <h2 className="font-semibold text-slate-900">{t('超级管理员账号')}</h2>
              <p className="text-xs text-slate-500">{t('独立于任何业务站；创建后安装向导自动关闭。')}</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Field label={t('用户名')}>
                  <input className={inputCls} value={admin.username} onChange={(e) => setAdmin({ ...admin, username: e.target.value })} />
                </Field>
                <Field label={t('显示昵称')}>
                  <input className={inputCls} value={admin.displayName} onChange={(e) => setAdmin({ ...admin, displayName: e.target.value })} />
                </Field>
                <Field label={t('密码')} hint={t('至少 6 位')}>
                  <input type="password" className={inputCls} value={admin.password} onChange={(e) => setAdmin({ ...admin, password: e.target.value })} />
                </Field>
              </div>
              <details className="rounded-xl bg-slate-50 border border-slate-200 p-4">
                <summary className="text-sm font-medium text-slate-700 cursor-pointer">{t('高级：自定义密钥（留空则自动生成）')}</summary>
                <div className="grid grid-cols-1 gap-3 mt-3">
                  <Field label="MASTER_KEY" hint={t('用于加密通道密钥等敏感配置')}>
                    <input className={inputCls} value={secrets.masterKey} onChange={(e) => setSecrets({ ...secrets, masterKey: e.target.value })} placeholder="openssl rand -hex 32" />
                  </Field>
                  <Field label="SESSION_SECRET" hint={t('用于签发客服登录会话')}>
                    <input className={inputCls} value={secrets.sessionSecret} onChange={(e) => setSecrets({ ...secrets, sessionSecret: e.target.value })} placeholder="openssl rand -hex 32" />
                  </Field>
                </div>
              </details>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={busy || admin.password.length < 6}
                  onClick={() => void applyInstall()}
                  className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium disabled:opacity-50"
                >
                  {busy ? t('安装中…') : t('完成安装')}
                </button>
                <button type="button" onClick={() => setStep(3)} className="px-3 py-2 text-sm text-slate-500 hover:text-slate-700">
                  {t('上一步')}
                </button>
              </div>
            </div>
          )}

          {/* ── Step 5: 完成 ── */}
          {step === 5 && (
            <div className="space-y-4">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center text-lg">✓</div>
                <div>
                  <h2 className="font-semibold text-slate-900">{t('安装完成')}</h2>
                  <p className="text-xs text-slate-500">{t('数据库已创建、管理员已创建。下面是可以直接用的部署文件。')}</p>
                </div>
              </div>

              {artifacts && (
                <div className="space-y-3">
                  <ArtifactBox
                    title="docker-compose.yml"
                    desc={t('MySQL + Redis + WaaChat 一键编排')}
                    body={artifacts.dockerCompose}
                    onDownload={() => download('compose')}
                  />
                  <ArtifactBox
                    title=".env"
                    desc={t('环境变量（数据库 / Redis / 密钥）')}
                    body={artifacts.envFile}
                    onDownload={() => download('env')}
                  />
                  <ArtifactBox
                    title="nginx.conf.example"
                    desc={t('反向代理示例（含 SSE 必需项）')}
                    body={artifacts.nginxExample}
                    onDownload={() => download('nginx')}
                  />
                  <ArtifactBox
                    title="README-INSTALL.md"
                    desc={t('部署说明')}
                    body={artifacts.readme}
                    onDownload={() => download('readme')}
                  />
                </div>
              )}

              <div className="flex items-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => router.push('/admin')}
                  className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium"
                >
                  {t('进入管理后台')}
                </button>
                <span className="text-xs text-slate-500">{t('下一步：到「接入站点」新建站点，拿 siteKey / siteSecret')}</span>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex justify-between gap-3 border-b border-slate-100 py-1">
      <dt className="text-slate-400 shrink-0">{k}</dt>
      <dd className="text-slate-700 truncate font-mono text-[11px]" title={v}>
        {v || '-'}
      </dd>
    </div>
  );
}

function NextBtn({ onClick, label, disabled }: { onClick: () => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium disabled:opacity-50"
    >
      {label}
    </button>
  );
}

function ArtifactBox({
  title,
  desc,
  body,
  onDownload,
}: {
  title: string;
  desc: string;
  body: string;
  onDownload: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const { t } = useI18n();
  return (
    <div className="rounded-xl border border-slate-200 overflow-hidden">
      <div className="flex items-center justify-between px-4 py-2.5 bg-slate-50 border-b border-slate-200">
        <div>
          <div className="text-sm font-medium text-slate-800">{title}</div>
          <div className="text-[11px] text-slate-500">{desc}</div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(body);
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              } catch {
                /* ignore */
              }
            }}
            className="text-[11px] px-2 py-1 rounded-lg border border-slate-200 hover:bg-slate-50"
          >
            {copied ? t('已复制') : t('复制')}
          </button>
          <button
            type="button"
            onClick={onDownload}
            className="text-[11px] px-2 py-1 rounded-lg bg-slate-800 text-white hover:bg-slate-700"
          >
            {t('下载')}
          </button>
        </div>
      </div>
      <pre className="text-[11px] leading-relaxed text-slate-700 bg-slate-900 text-slate-200 overflow-auto max-h-56 p-3">
        <code className="text-slate-200">{body}</code>
      </pre>
    </div>
  );
}
