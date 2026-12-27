ALTER TABLE notifications
  MODIFY message TEXT NOT NULL,
  ADD COLUMN publishedAt DATETIME(3) NULL,
  ADD COLUMN audience VARCHAR(16) NOT NULL DEFAULT 'TEACHER';

UPDATE notifications n SET publishedAt = n.createdAt
WHERE EXISTS (SELECT 1 FROM userHasNotifications u WHERE u.notificationId = n.id);
