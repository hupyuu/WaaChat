import { fail, handleApiError, ok } from '@/lib/http';
import { buildArtifacts } from '@/lib/install-artifacts';
import { readInstallConfig } from '@/lib/install-config';

const MIME: Record<string, string> = {
  env: 'text/plain; charset=utf-8',
  compose: 'text/yaml; charset=utf-8',
  nginx: 'text/plain; charset=utf-8',
  readme: 'text/markdown; charset=utf-8',
};

const FILENAME: Record<string, string> = {
  env: '.env',
  compose: 'docker-compose.yml',
  nginx: 'nginx.conf.example',
  readme: 'README-INSTALL.md',
};

/**
 * 安装产物下载（.env / docker-compose.yml / nginx 示例 / 部署说明）。
 *
 * `?format=env|compose|nginx|readme` → 直接下载单个文件；
 * 不带 format → 返回全部内容（JSON）。
 */
export async function GET(req: Request) {
  try {
    const cfg = readInstallConfig();
    if (!cfg) return fail('尚未完成安装，无法生成部署产物', 400);
    const artifacts = buildArtifacts(cfg);
    const format = new URL(req.url).searchParams.get('format');

    if (format && MIME[format]) {
      const body =
        format === 'env'
          ? artifacts.envFile
          : format === 'compose'
            ? artifacts.dockerCompose
            : format === 'nginx'
              ? artifacts.nginxExample
              : artifacts.readme;
      return new Response(body, {
        status: 200,
        headers: {
          'Content-Type': MIME[format],
          'Content-Disposition': `attachment; filename="${FILENAME[format]}"`,
          'Cache-Control': 'no-store',
        },
      });
    }

    return ok(artifacts);
  } catch (err) {
    return handleApiError(err);
  }
}
