import { useEffect, type ComponentType } from "react";
import { createBrowserRouter, Navigate, Outlet, useLocation } from "react-router";

import { DialogHost } from "@/components/dialog-host";
import { WsRuntime } from "@/components/ws-runtime";
import { channelsPagePath, legacyModelsRedirect } from "@/utils/admin/channel-route";
import HomeLayout from "@/pages/home/layout";
import Login from "@/pages/login";
import PayReturn from "@/pages/pay/return";
import { useMeStore } from "@/store/me";
import { getToken } from "@/utils/storage/token";

/**
 * 旧的模型页地址：模型管理已并入渠道与模型主从页，保留 ?channel= / ?model= / ?test= 查询串，
 * 旧代码经路由 state 带来的模型也转成查询参数。
 */
function LegacyModelsRedirect() {
  const location = useLocation();
  return <Navigate to={legacyModelsRedirect(location.search, location.state)} replace />;
}

function RequireAuth() {
  const location = useLocation();
  const loggedIn = !!getToken();

  /** 登录后进入应用、或带着有效令牌启动时，拉一次当前用户资料（侧栏、画布右上角、个人中心共用） */
  useEffect(() => {
    if (loggedIn) void useMeStore.getState().fetchMe();
  }, [loggedIn]);

  if (!loggedIn) {
    const next = `${location.pathname}${location.search}${location.hash}`;
    return <Navigate to={`/login?next=${encodeURIComponent(next)}`} replace />;
  }

  return (
    <>
      {/* 登录态下常驻：任务 WebSocket 在列表页、画布页之间不断线 */}
      {!/^\/canvas\/[^/]+\/reader\/?$/.test(location.pathname) && <WsRuntime />}
      <Outlet />
    </>
  );
}

/** 根布局：全站弹窗挂在路由里面，弹窗内可以用 Link / useNavigate */
function RootLayout() {
  return (
    <>
      <Outlet />
      <DialogHost />
    </>
  );
}

function page(load: () => Promise<{ default: ComponentType }>) {
  return async () => ({ Component: (await load()).default });
}

export const router = createBrowserRouter([
  {
    element: <RootLayout />,
    hydrateFallbackElement: (
      <div role="status" className="grid min-h-dvh place-items-center">
        正在加载…
      </div>
    ),
    children: [
      {
        path: "/login",
        element: <Login />,
      },
      /** 付款完成后渠道把浏览器跳回这里：不要求登录态已就绪，页面自己处理未登录 */
      {
        path: "/pay/return",
        element: <PayReturn />,
      },
      {
        element: <RequireAuth />,
        children: [
          /** 命令行登录的确认页：授权的就是当前账号，所以要登录；未登录会带着 ?code= 跳去登录再回来 */
          {
            path: "/cli/authorize",
            lazy: page(() => import("@/pages/cli/authorize")),
          },
          {
            /** 首页和所有画布共用侧栏 + 顶栏 */
            element: <HomeLayout />,
            children: [
              { index: true, lazy: page(() => import("@/pages/home")) },
              { path: "canvases", lazy: page(() => import("@/pages/home/canvas-list")) },
              { path: "assets", lazy: page(() => import("@/pages/assets")) },
              { path: "drama", lazy: page(() => import("@/pages/drama")) },
              { path: "marketing", lazy: page(() => import("@/pages/marketing")) },
              /** 旧的「新对话」地址：新建对话现在就是创作页 */
              { path: "conversations/new", element: <Navigate to="/" replace /> },
              { path: "conversations/:id", lazy: page(() => import("@/pages/conversation")) },
              { path: "profile", lazy: page(() => import("@/pages/profile")) },
              /** 命令行（CLI）：自己那页，用户与后台共用同一个组件 */
              { path: "cli", lazy: page(() => import("@/pages/cli")) },
              { path: "cli/docs", lazy: page(() => import("@/pages/cli/docs")) },
            ],
          },
          {
            path: "canvas",
            element: <Navigate to="/" replace />,
          },
          {
            path: "canvas/:id",
            lazy: page(() => import("@/pages/canvas")),
          },
          /** 短剧工作台：全屏，与 /canvas/:id 同层级，不带首页侧栏 */
          {
            path: "drama/:id",
            lazy: page(() => import("@/pages/drama/workspace")),
          },
          { path: "canvas/:id/reader", lazy: page(() => import("@/pages/canvas/shared-reader")) },
          {
            path: "canvas/:id/collaboration",
            lazy: page(() => import("@/pages/canvas/collaboration")),
          },
          {
            path: "drama/:id/reader",
            lazy: async () => {
              const { default: Workspace } = await import("@/pages/drama/workspace");
              return { Component: () => <Workspace viewer /> };
            },
          },
          /** 营销创作台：全屏，与短剧工作台同级，不带首页侧栏 */
          {
            path: "marketing/:id",
            lazy: page(() => import("@/pages/marketing/detail")),
          },
          /** 片段工作区：全屏，与短剧工作台同级，一集一页 */
          {
            path: "drama/:id/ep/:no",
            lazy: page(() => import("@/pages/drama/studio")),
          },
          {
            path: "admin",
            lazy: page(() => import("@/pages/admin/layout")),
            children: [
              { index: true, element: <Navigate to="ai/overview" replace /> },
              { path: "ai", element: <Navigate to="overview" replace /> },
              {
                path: "ai/overview",
                /** 总览带图表库（recharts，体量大），按路由拆成单独的包，不拖慢画布与其他页面的首屏 */
                lazy: async () => ({
                  Component: (await import("@/pages/admin/ai/overview")).default,
                }),
              },
              {
                path: "ai/queue",
                /** 任务队列页按路由拆包：只有运维 / 管理员才会打开 */
                lazy: async () => ({
                  Component: (await import("@/pages/admin/ai/queue")).default,
                }),
              },
              { path: "ai/models", element: <LegacyModelsRedirect /> },
              // 旧链接：新建模型曾占用这个地址，现在模型在渠道与模型主从页里管理
              { path: "ai/models/new", element: <Navigate to={channelsPagePath()} replace /> },
              { path: "ai/channels", lazy: page(() => import("@/pages/admin/ai/channels")) },
              // 开拍设置的题材 / 画风目录：导航里紧跟在模型渠道下面
              { path: "drama-presets", lazy: page(() => import("@/pages/admin/drama-presets")) },
              { path: "ai/plugins", lazy: page(() => import("@/pages/admin/ai/plugins")) },
              { path: "agent", element: <Navigate to="skills" replace /> },
              { path: "agent/skills", lazy: page(() => import("@/pages/admin/agent-skills")) },
              {
                path: "drama-prompt-presets",
                lazy: async () => ({
                  Component: (await import("@/pages/admin/drama-prompt-presets")).default,
                }),
              },
              // 旧的详情页链接：跳到列表页并打开详情弹窗
              {
                path: "agent/skills/:name",
                lazy: page(() => import("@/pages/admin/agent-skills/skill-detail")),
              },
              { path: "agent/steps", lazy: page(() => import("@/pages/admin/agent-steps")) },
              { path: "agent/runs", lazy: page(() => import("@/pages/admin/agent-runs")) },
              { path: "agent/tokens", lazy: page(() => import("@/pages/admin/agent-tokens")) },
              { path: "cli", lazy: page(() => import("@/pages/cli")) },
              { path: "cli/docs", lazy: page(() => import("@/pages/cli/docs")) },
              { path: "users", lazy: page(() => import("@/pages/admin/users")) },
              { path: "payment", lazy: page(() => import("@/pages/admin/payment")) },
              { path: "usage", lazy: page(() => import("@/pages/admin/usage")) },
              { path: "logs", element: <Navigate to="audits" replace /> },
              { path: "logs/audits", lazy: page(() => import("@/pages/admin/logs")) },
              { path: "settings", element: <Navigate to="storage" replace /> },
              { path: "settings/storage", lazy: page(() => import("@/pages/admin/storage")) },
              {
                path: "settings/image-processor",
                lazy: page(() => import("@/pages/admin/image-processor")),
              },
              {
                path: "settings/register",
                lazy: page(() => import("@/pages/admin/settings/register-settings")),
              },
              {
                path: "settings/pricing",
                lazy: page(() => import("@/pages/admin/settings/pricing-settings")),
              },
              {
                path: "settings/email",
                lazy: page(() => import("@/pages/admin/settings/email-settings")),
              },
              {
                path: "settings/announcements",
                lazy: page(() => import("@/pages/admin/settings/announcements")),
              },
              {
                path: "settings/showcase",
                lazy: page(() => import("@/pages/admin/settings/showcase")),
              },
              {
                path: "settings/version",
                lazy: page(() => import("@/pages/admin/settings/version-settings")),
              },
            ],
          },
        ],
      },
    ],
  },
]);
