# 📊 SonarCloud Issues Report

## Summary

| Category | Total Issues | Shown |
|----------|-------------|-------|
| 🔒 Security | 11 | 11 |
| 🐛 Reliability | 55 | 39 |
| 🔧 Maintainability | 133 | 0 |

**Total issues:** 199 (showing top 50 prioritized by: Security > Reliability > Maintainability)

---

## 🔒 Security (11/11)

- **"npx" can install packages on-demand and run their lifecycle scripts.**
  .github/workflows/frontend-accessibility.yml:46
  https://github.com/rocket-meals/rocket-meals/blob/master/.github/workflows/frontend-accessibility.yml#L46

- **Make sure that no untrusted code is executed from a fork.**
  .github/workflows/store-screenshots.yml:68
  https://github.com/rocket-meals/rocket-meals/blob/master/.github/workflows/store-screenshots.yml#L68

- **Make sure that no untrusted code is executed from a fork.**
  .github/workflows/store-screenshots.yml:124
  https://github.com/rocket-meals/rocket-meals/blob/master/.github/workflows/store-screenshots.yml#L124

- **Make sure that no untrusted code is executed from a fork.**
  .github/workflows/store-screenshots.yml:151
  https://github.com/rocket-meals/rocket-meals/blob/master/.github/workflows/store-screenshots.yml#L151

- **Make sure the "PATH" variable only contains fixed, unwriteable directories.**
  apps/backend/Backend/directusExtensions/directus-extension-rocket-meals-bundle/extension.config.mjs:100
  https://github.com/rocket-meals/rocket-meals/blob/master/apps/backend/Backend/directusExtensions/directus-extension-rocket-meals-bundle/extension.config.mjs#L100

- **This image might run with "root" as the default user. Make sure it is safe here.**
  apps/backend/dockerOffsiteBackup/Dockerfile:6
  https://github.com/rocket-meals/rocket-meals/blob/master/apps/backend/dockerOffsiteBackup/Dockerfile#L6

- **Make sure the "PATH" variable only contains fixed, unwriteable directories.**
  apps/frontend/app/scripts/export-web-tenants.js:68
  https://github.com/rocket-meals/rocket-meals/blob/master/apps/frontend/app/scripts/export-web-tenants.js#L68

- **Make sure the "PATH" variable only contains fixed, unwriteable directories.**
  apps/frontend/cloud-simulator/run.mjs:51
  https://github.com/rocket-meals/rocket-meals/blob/master/apps/frontend/cloud-simulator/run.mjs#L51

- **Client-Side Request Forgery via unsanitized user input**
  apps/maintenance-server/server.mjs:185
  https://github.com/rocket-meals/rocket-meals/blob/master/apps/maintenance-server/server.mjs#L185

- **CORS Injection via unsanitized user input**
  apps/maintenance-server/server.mjs:227
  https://github.com/rocket-meals/rocket-meals/blob/master/apps/maintenance-server/server.mjs#L227

- **Make sure this weak hash algorithm is not used in a sensitive context here.**
  apps/scripts/store-screenshots-load.ts:55
  https://github.com/rocket-meals/rocket-meals/blob/master/apps/scripts/store-screenshots-load.ts#L55

## 🐛 Reliability (39/55)

- **Prefer `String#codePointAt()` over `String#charCodeAt()`.**
  apps/backend/Backend/directusExtensions/directus-extension-rocket-meals-bundle/src/ai-connect-endpoint/index.ts:102
  https://github.com/rocket-meals/rocket-meals/blob/master/apps/backend/Backend/directusExtensions/directus-extension-rocket-meals-bundle/src/ai-connect-endpoint/index.ts#L102

- **Review this async function: it has no await expression.**
  apps/backend/Backend/directusExtensions/directus-extension-rocket-meals-bundle/src/food-feedback-comment-history-hook/index.ts:24
  https://github.com/rocket-meals/rocket-meals/blob/master/apps/backend/Backend/directusExtensions/directus-extension-rocket-meals-bundle/src/food-feedback-comment-history-hook/index.ts#L24

- **Prefer `String#codePointAt()` over `String#charCodeAt()`.**
  apps/backend/Backend/directusExtensions/directus-extension-rocket-meals-bundle/src/helpers/ai-connect/AiConnectAppLoginCode.ts:152
  https://github.com/rocket-meals/rocket-meals/blob/master/apps/backend/Backend/directusExtensions/directus-extension-rocket-meals-bundle/src/helpers/ai-connect/AiConnectAppLoginCode.ts#L152

- **Prefer `String#codePointAt()` over `String#charCodeAt()`.**
  apps/backend/Backend/directusExtensions/directus-extension-rocket-meals-bundle/src/helpers/ai-connect/AiConnectOAuthHelper.ts:205
  https://github.com/rocket-meals/rocket-meals/blob/master/apps/backend/Backend/directusExtensions/directus-extension-rocket-meals-bundle/src/helpers/ai-connect/AiConnectOAuthHelper.ts#L205

- **Prefer `String#codePointAt()` over `String#charCodeAt()`.**
  apps/backend/Backend/directusExtensions/directus-extension-rocket-meals-bundle/src/helpers/ai-connect/AiConnectOAuthHelper.ts:205
  https://github.com/rocket-meals/rocket-meals/blob/master/apps/backend/Backend/directusExtensions/directus-extension-rocket-meals-bundle/src/helpers/ai-connect/AiConnectOAuthHelper.ts#L205

- **Review this async function: it has no await expression.**
  apps/backend/Backend/directusExtensions/directus-extension-rocket-meals-bundle/src/helpers/ai/image/ImageRawGeneratorChatGpt.ts:133
  https://github.com/rocket-meals/rocket-meals/blob/master/apps/backend/Backend/directusExtensions/directus-extension-rocket-meals-bundle/src/helpers/ai/image/ImageRawGeneratorChatGpt.ts#L133

- **Prefer `String.fromCodePoint()` over `String.fromCharCode()`.**
  apps/backend/Backend/directusExtensions/directus-extension-rocket-meals-bundle/src/helpers/rocket-meals-module/FeatureWishSummaryHelper.ts:112
  https://github.com/rocket-meals/rocket-meals/blob/master/apps/backend/Backend/directusExtensions/directus-extension-rocket-meals-bundle/src/helpers/rocket-meals-module/FeatureWishSummaryHelper.ts#L112

- **Provide a compare function that depends on "String.localeCompare", to reliably sort elements alphabetically.**
  apps/backend/Backend/directusExtensions/directus-extension-rocket-meals-bundle/src/helpers/UniversityAffiliationHelper.ts:80
  https://github.com/rocket-meals/rocket-meals/blob/master/apps/backend/Backend/directusExtensions/directus-extension-rocket-meals-bundle/src/helpers/UniversityAffiliationHelper.ts#L80

- **Provide a compare function that depends on "String.localeCompare", to reliably sort elements alphabetically.**
  apps/backend/Backend/directusExtensions/directus-extension-rocket-meals-bundle/src/housing-sync-hook/darmstadt/StudierendenwerkDarmstadtApartmentsParser.ts:38
  https://github.com/rocket-meals/rocket-meals/blob/master/apps/backend/Backend/directusExtensions/directus-extension-rocket-meals-bundle/src/housing-sync-hook/darmstadt/StudierendenwerkDarmstadtApartmentsParser.ts#L38

- **Promises must be awaited, end with a call to .catch, end with a call to .then with a rejection handler or be explicitly marked as ignored with the `void` operator.**
  apps/backend/Backend/directusExtensions/directus-extension-rocket-meals-bundle/src/rocket-meals-module/app-feedbacks/app-feedback-chat-page.vue:257
  https://github.com/rocket-meals/rocket-meals/blob/master/apps/backend/Backend/directusExtensions/directus-extension-rocket-meals-bundle/src/rocket-meals-module/app-feedbacks/app-feedback-chat-page.vue#L257

- **Promises must be awaited, end with a call to .catch, end with a call to .then with a rejection handler or be explicitly marked as ignored with the `void` operator.**
  apps/backend/Backend/directusExtensions/directus-extension-rocket-meals-bundle/src/rocket-meals-module/chats/chat-page.vue:185
  https://github.com/rocket-meals/rocket-meals/blob/master/apps/backend/Backend/directusExtensions/directus-extension-rocket-meals-bundle/src/rocket-meals-module/chats/chat-page.vue#L185

- **Promises must be awaited, end with a call to .catch, end with a call to .then with a rejection handler or be explicitly marked as ignored with the `void` operator.**
  apps/backend/Backend/directusExtensions/directus-extension-rocket-meals-bundle/src/rocket-meals-module/chats/chats-page.vue:117
  https://github.com/rocket-meals/rocket-meals/blob/master/apps/backend/Backend/directusExtensions/directus-extension-rocket-meals-bundle/src/rocket-meals-module/chats/chats-page.vue#L117

- **Promises must be awaited, end with a call to .catch, end with a call to .then with a rejection handler or be explicitly marked as ignored with the `void` operator.**
  apps/backend/Backend/directusExtensions/directus-extension-rocket-meals-bundle/src/rocket-meals-module/feature-wishes/feature-wish-page.vue:249
  https://github.com/rocket-meals/rocket-meals/blob/master/apps/backend/Backend/directusExtensions/directus-extension-rocket-meals-bundle/src/rocket-meals-module/feature-wishes/feature-wish-page.vue#L249

- **Promises must be awaited, end with a call to .catch, end with a call to .then with a rejection handler or be explicitly marked as ignored with the `void` operator.**
  apps/backend/Backend/directusExtensions/directus-extension-rocket-meals-bundle/src/rocket-meals-module/feature-wishes/feature-wishes-page.vue:249
  https://github.com/rocket-meals/rocket-meals/blob/master/apps/backend/Backend/directusExtensions/directus-extension-rocket-meals-bundle/src/rocket-meals-module/feature-wishes/feature-wishes-page.vue#L249

- **Promises must be awaited, end with a call to .catch, end with a call to .then with a rejection handler or be explicitly marked as ignored with the `void` operator.**
  apps/backend/Backend/directusExtensions/directus-extension-rocket-meals-bundle/src/rocket-meals-module/food-feedbacks/food-feedback-chat-page.vue:327
  https://github.com/rocket-meals/rocket-meals/blob/master/apps/backend/Backend/directusExtensions/directus-extension-rocket-meals-bundle/src/rocket-meals-module/food-feedbacks/food-feedback-chat-page.vue#L327

- **Promises must be awaited, end with a call to .catch, end with a call to .then with a rejection handler or be explicitly marked as ignored with the `void` operator.**
  apps/backend/Backend/directusExtensions/directus-extension-rocket-meals-bundle/src/rocket-meals-module/food-feedbacks/food-feedback-chat-page.vue:326
  https://github.com/rocket-meals/rocket-meals/blob/master/apps/backend/Backend/directusExtensions/directus-extension-rocket-meals-bundle/src/rocket-meals-module/food-feedbacks/food-feedback-chat-page.vue#L326

- **Promises must be awaited, end with a call to .catch, end with a call to .then with a rejection handler or be explicitly marked as ignored with the `void` operator.**
  apps/backend/Backend/directusExtensions/directus-extension-rocket-meals-bundle/src/rocket-meals-module/food-feedbacks/food-feedbacks-page.vue:303
  https://github.com/rocket-meals/rocket-meals/blob/master/apps/backend/Backend/directusExtensions/directus-extension-rocket-meals-bundle/src/rocket-meals-module/food-feedbacks/food-feedbacks-page.vue#L303

- **Promises must be awaited, end with a call to .catch, end with a call to .then with a rejection handler or be explicitly marked as ignored with the `void` operator.**
  apps/backend/Backend/directusExtensions/directus-extension-rocket-meals-bundle/src/rocket-meals-module/friendship-network/friendship-network-page.vue:367
  https://github.com/rocket-meals/rocket-meals/blob/master/apps/backend/Backend/directusExtensions/directus-extension-rocket-meals-bundle/src/rocket-meals-module/friendship-network/friendship-network-page.vue#L367

- **Promises must be awaited, end with a call to .catch, end with a call to .then with a rejection handler or be explicitly marked as ignored with the `void` operator.**
  apps/backend/Backend/directusExtensions/directus-extension-rocket-meals-bundle/src/rocket-meals-module/live-pulse/live-pulse-page.vue:166
  https://github.com/rocket-meals/rocket-meals/blob/master/apps/backend/Backend/directusExtensions/directus-extension-rocket-meals-bundle/src/rocket-meals-module/live-pulse/live-pulse-page.vue#L166

- **Promises must be awaited, end with a call to .catch, end with a call to .then with a rejection handler or be explicitly marked as ignored with the `void` operator.**
  apps/backend/Backend/directusExtensions/directus-extension-rocket-meals-bundle/src/rocket-meals-module/live-pulse/live-pulse-page.vue:447
  https://github.com/rocket-meals/rocket-meals/blob/master/apps/backend/Backend/directusExtensions/directus-extension-rocket-meals-bundle/src/rocket-meals-module/live-pulse/live-pulse-page.vue#L447

- **Promises must be awaited, end with a call to .catch, end with a call to .then with a rejection handler or be explicitly marked as ignored with the `void` operator.**
  apps/backend/Backend/directusExtensions/directus-extension-rocket-meals-bundle/src/rocket-meals-module/mcp-instruction/mcp-instruction-page.vue:128
  https://github.com/rocket-meals/rocket-meals/blob/master/apps/backend/Backend/directusExtensions/directus-extension-rocket-meals-bundle/src/rocket-meals-module/mcp-instruction/mcp-instruction-page.vue#L128

- **Promises must be awaited, end with a call to .catch, end with a call to .then with a rejection handler or be explicitly marked as ignored with the `void` operator.**
  apps/backend/Backend/directusExtensions/directus-extension-rocket-meals-bundle/src/rocket-meals-module/mcp-instruction/mcp-instruction-page.vue:117
  https://github.com/rocket-meals/rocket-meals/blob/master/apps/backend/Backend/directusExtensions/directus-extension-rocket-meals-bundle/src/rocket-meals-module/mcp-instruction/mcp-instruction-page.vue#L117

- **Promises must be awaited, end with a call to .catch, end with a call to .then with a rejection handler or be explicitly marked as ignored with the `void` operator.**
  apps/backend/Backend/directusExtensions/directus-extension-rocket-meals-bundle/src/rocket-meals-module/mcp-instruction/mcp-instruction-page.vue:149
  https://github.com/rocket-meals/rocket-meals/blob/master/apps/backend/Backend/directusExtensions/directus-extension-rocket-meals-bundle/src/rocket-meals-module/mcp-instruction/mcp-instruction-page.vue#L149

- **Promises must be awaited, end with a call to .catch, end with a call to .then with a rejection handler or be explicitly marked as ignored with the `void` operator.**
  apps/backend/Backend/directusExtensions/directus-extension-rocket-meals-bundle/src/rocket-meals-module/profiles/profile-push-page.vue:125
  https://github.com/rocket-meals/rocket-meals/blob/master/apps/backend/Backend/directusExtensions/directus-extension-rocket-meals-bundle/src/rocket-meals-module/profiles/profile-push-page.vue#L125

- **Promises must be awaited, end with a call to .catch, end with a call to .then with a rejection handler or be explicitly marked as ignored with the `void` operator.**
  apps/backend/Backend/directusExtensions/directus-extension-rocket-meals-bundle/src/rocket-meals-module/profiles/profiles-page.vue:74
  https://github.com/rocket-meals/rocket-meals/blob/master/apps/backend/Backend/directusExtensions/directus-extension-rocket-meals-bundle/src/rocket-meals-module/profiles/profiles-page.vue#L74

- **Promises must be awaited, end with a call to .catch, end with a call to .then with a rejection handler or be explicitly marked as ignored with the `void` operator.**
  apps/backend/Backend/directusExtensions/directus-extension-rocket-meals-bundle/src/rocket-meals-module/support-chat/support-chat-conversation.vue:125
  https://github.com/rocket-meals/rocket-meals/blob/master/apps/backend/Backend/directusExtensions/directus-extension-rocket-meals-bundle/src/rocket-meals-module/support-chat/support-chat-conversation.vue#L125

- **Promises must be awaited, end with a call to .catch, end with a call to .then with a rejection handler or be explicitly marked as ignored with the `void` operator.**
  apps/backend/Backend/directusExtensions/directus-extension-rocket-meals-bundle/src/rocket-meals-module/workflows/workflow-detail-page.vue:80
  https://github.com/rocket-meals/rocket-meals/blob/master/apps/backend/Backend/directusExtensions/directus-extension-rocket-meals-bundle/src/rocket-meals-module/workflows/workflow-detail-page.vue#L80

- **Promises must be awaited, end with a call to .catch, end with a call to .then with a rejection handler or be explicitly marked as ignored with the `void` operator.**
  apps/backend/Backend/directusExtensions/directus-extension-rocket-meals-bundle/src/rocket-meals-module/workflows/workflow-detail-page.vue:89
  https://github.com/rocket-meals/rocket-meals/blob/master/apps/backend/Backend/directusExtensions/directus-extension-rocket-meals-bundle/src/rocket-meals-module/workflows/workflow-detail-page.vue#L89

- **Promises must be awaited, end with a call to .catch, end with a call to .then with a rejection handler or be explicitly marked as ignored with the `void` operator.**
  apps/backend/Backend/directusExtensions/directus-extension-rocket-meals-bundle/src/rocket-meals-module/workflows/workflow-detail-page.vue:95
  https://github.com/rocket-meals/rocket-meals/blob/master/apps/backend/Backend/directusExtensions/directus-extension-rocket-meals-bundle/src/rocket-meals-module/workflows/workflow-detail-page.vue#L95

- **Promises must be awaited, end with a call to .catch, end with a call to .then with a rejection handler or be explicitly marked as ignored with the `void` operator.**
  apps/backend/Backend/directusExtensions/directus-extension-rocket-meals-bundle/src/rocket-meals-module/workflows/workflow-detail-page.vue:123
  https://github.com/rocket-meals/rocket-meals/blob/master/apps/backend/Backend/directusExtensions/directus-extension-rocket-meals-bundle/src/rocket-meals-module/workflows/workflow-detail-page.vue#L123

- **Promises must be awaited, end with a call to .catch, end with a call to .then with a rejection handler or be explicitly marked as ignored with the `void` operator.**
  apps/backend/Backend/directusExtensions/directus-extension-rocket-meals-bundle/src/rocket-meals-module/workflows/workflow-detail-page.vue:138
  https://github.com/rocket-meals/rocket-meals/blob/master/apps/backend/Backend/directusExtensions/directus-extension-rocket-meals-bundle/src/rocket-meals-module/workflows/workflow-detail-page.vue#L138

- **Promises must be awaited, end with a call to .catch, end with a call to .then with a rejection handler or be explicitly marked as ignored with the `void` operator.**
  apps/backend/Backend/directusExtensions/directus-extension-rocket-meals-bundle/src/rocket-meals-module/workflows/workflow-detail-page.vue:153
  https://github.com/rocket-meals/rocket-meals/blob/master/apps/backend/Backend/directusExtensions/directus-extension-rocket-meals-bundle/src/rocket-meals-module/workflows/workflow-detail-page.vue#L153

- **Promises must be awaited, end with a call to .catch, end with a call to .then with a rejection handler or be explicitly marked as ignored with the `void` operator.**
  apps/backend/Backend/directusExtensions/directus-extension-rocket-meals-bundle/src/rocket-meals-module/workflows/workflow-run-drawer.vue:86
  https://github.com/rocket-meals/rocket-meals/blob/master/apps/backend/Backend/directusExtensions/directus-extension-rocket-meals-bundle/src/rocket-meals-module/workflows/workflow-run-drawer.vue#L86

- **Promises must be awaited, end with a call to .catch, end with a call to .then with a rejection handler or be explicitly marked as ignored with the `void` operator.**
  apps/backend/Backend/directusExtensions/directus-extension-rocket-meals-bundle/src/rocket-meals-module/workflows/workflows-page.vue:146
  https://github.com/rocket-meals/rocket-meals/blob/master/apps/backend/Backend/directusExtensions/directus-extension-rocket-meals-bundle/src/rocket-meals-module/workflows/workflows-page.vue#L146

- **Promises must be awaited, end with a call to .catch, end with a call to .then with a rejection handler or be explicitly marked as ignored with the `void` operator.**
  apps/backend/Backend/directusExtensions/directus-extension-rocket-meals-bundle/src/rocket-meals-module/workflows/workflows-page.vue:167
  https://github.com/rocket-meals/rocket-meals/blob/master/apps/backend/Backend/directusExtensions/directus-extension-rocket-meals-bundle/src/rocket-meals-module/workflows/workflows-page.vue#L167

- **Promises must be awaited, end with a call to .catch, end with a call to .then with a rejection handler or be explicitly marked as ignored with the `void` operator.**
  apps/frontend/app/app/(app)/experimentell/store-versions/index.tsx:92
  https://github.com/rocket-meals/rocket-meals/blob/master/apps/frontend/app/app/(app)/experimentell/store-versions/index.tsx#L92

- **Promises must be awaited, end with a call to .catch, end with a call to .then with a rejection handler or be explicitly marked as ignored with the `void` operator.**
  apps/frontend/app/app/(app)/experimentell/store-versions/index.tsx:93
  https://github.com/rocket-meals/rocket-meals/blob/master/apps/frontend/app/app/(app)/experimentell/store-versions/index.tsx#L93

- **Review this async function: it has no await expression.**
  apps/frontend/app/components/AppPlaybook/FoodFeedbackCommentTimelinePlaybook.tsx:53
  https://github.com/rocket-meals/rocket-meals/blob/master/apps/frontend/app/components/AppPlaybook/FoodFeedbackCommentTimelinePlaybook.tsx#L53

- **Review this async function: it has no await expression.**
  apps/frontend/app/components/AppPlaybook/FoodFeedbackCommentTimelinePlaybook.tsx:54
  https://github.com/rocket-meals/rocket-meals/blob/master/apps/frontend/app/components/AppPlaybook/FoodFeedbackCommentTimelinePlaybook.tsx#L54

