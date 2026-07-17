# 大唐异闻录：青石村

第一章 R10 Web 试玩版，基于 Cocos Creator 3.8.8 构建。

## 在线试玩

部署到 GitHub Pages 后，访问：

`https://<你的 GitHub 用户名>.github.io/datang-rpg-qingshi/`

## 本地运行

```powershell
py -3 -m http.server 4173 --directory site
```

然后打开 <http://127.0.0.1:4173/>。

操作：W/A/S/D 移动，E 交互，Q 细察，P 系统菜单，C 角色菜单。

## 发布内容

- `cocos-qingshi-village/`：Cocos Creator 工程源码与测试脚本。
- `site/`：R10 final Web 构建，作为 GitHub Pages 发布目录。
- `.github/workflows/pages.yml`：GitHub Pages 自动部署流程。

本仓库不提交 Cocos 临时目录、浏览器调试缓存和历史发布 ZIP。

