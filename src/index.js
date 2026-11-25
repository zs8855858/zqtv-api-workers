export default {
  // Cron 定时触发
  async scheduled(event, env, ctx) {
    console.log(`[scheduled] 触发自动构建`);
    ctx.waitUntil(dispatchWorkflow(env));
  },

  // HTTP 请求触发（限定路径，防止爬虫白刷）
  async fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);

    // 只有访问 /dispatch 才触发，其它一律放过
    if (pathname !== "/dispatch") {
      return new Response("ok", { status: 200 });
    }

    ctx.waitUntil(dispatchWorkflow(env));
    return new Response("workflow_dispatch triggered", { status: 202 });
  },
};

// 执行 dispatch 并带重试
async function dispatchWorkflow(env, maxRetries = 3) {
  const token = env.GITHUB_TOKEN;
  const owner = env.GITHUB_OWNER;
  const repo = env.GITHUB_REPO;
  const workflow = env.GITHUB_WORKFLOW;
  const ref = env.GITHUB_REF;

  if (!token || !owner || !repo || !workflow || !ref) {
    console.error("缺少必要环境变量: token, owner, repo, workflow, ref");
    return;
  }

  const url = `https://api.github.com/repos/${owner}/${repo}/actions/workflows/${workflow}/dispatches`;
  const body = { ref };

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${token}`,
          "Accept": "application/vnd.github+json",
          "X-GitHub-Api-Version": "2022-11-28",
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      });

      if (response.status === 204) {
        console.log(`workflow_dispatch 成功 (第 ${attempt} 次尝试, HTTP 204)`);
        return;
      } else {
        const text = await response.text();
        console.warn(`第 ${attempt} 次尝试失败: HTTP ${response.status} - ${text}`);
      }
    } catch (error) {
      console.error(`第 ${attempt} 次尝试异常: ${error.message}`);
    }

    // 非最后一次则等待后重试
    if (attempt < maxRetries) {
      await sleep(3000 * attempt); // 3s / 6s / 9s 递增退避
    }
  }

  console.error(`workflow_dispatch 最终失败（已重试 ${maxRetries} 次）`);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
