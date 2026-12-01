ALTER TABLE "Notification" ADD COLUMN "targetPath" TEXT;

-- Keep existing seeded notifications navigable after an additive migration.
UPDATE "Notification" n SET "targetPath" = '/deployment-plans?planId=' || p.id
FROM "DeploymentPlan" p
WHERE n."title" = 'Kế hoạch mới chờ duyệt'
  AND n."userId" = (SELECT id FROM "User" WHERE email = 'manager@example.com')
  AND p."name" = 'Vá bảo mật Chrome & Windows tháng 11';

UPDATE "Notification" n SET "targetPath" = '/patches?patchId=' || p.id
FROM "Patch" p
WHERE n."title" = 'Cảnh báo bản vá CRITICAL'
  AND n."userId" = (SELECT id FROM "User" WHERE email = 'security@example.com')
  AND p."code" = 'CVE-2026-2115';

UPDATE "Notification" n SET "targetPath" = '/devices?deviceId=' || d.id
FROM "Device" d
WHERE n."title" = 'Thiết bị cần khởi động lại'
  AND n."userId" = (SELECT id FROM "User" WHERE email = 'minh.tran@example.com')
  AND d."hostname" = 'DEV-WS-031';

UPDATE "Notification" n SET "targetPath" = '/deployment-plans?planId=' || p.id
FROM "DeploymentPlan" p
WHERE n."title" = 'Task triển khai thất bại'
  AND n."userId" = (SELECT id FROM "User" WHERE email = 'helpdesk@example.com')
  AND p."name" = 'Triển khai Office & 7-Zip phòng Kỹ thuật';

UPDATE "Notification" n SET "targetPath" = '/deployment-plans?planId=' || p.id
FROM "DeploymentPlan" p
WHERE n."title" = 'Kế hoạch cần chỉnh sửa'
  AND n."userId" = (SELECT id FROM "User" WHERE email = 'helpdesk@example.com')
  AND p."name" = 'Nâng cấp Windows 11 24H2 toàn công ty';

UPDATE "Notification" n SET "targetPath" = '/devices?deviceId=' || d.id
FROM "Device" d
WHERE n."title" = 'Thiết bị của bạn cần cập nhật'
  AND n."userId" = (SELECT id FROM "User" WHERE email = 'user@example.com')
  AND d."hostname" = 'ACC-PC-012';
