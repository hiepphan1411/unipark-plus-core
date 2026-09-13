-- Insert 1 the RFID moi vao he thong (bang rfid_cards).
--
-- CACH DUNG:
-- 1. Quet the that tai dau doc CONG VAO (sketch_sep6c.ino), xem Serial Monitor, copy dong
--    "MA THE RFID VUA QUET (CONG VAO): ...".
-- 2. Thay 'TEST_CARD_UID_REPLACE_ME' ben duoi bang ma the that vua copy duoc.
-- 3. (Tuy chon) Doi email trong subquery neu muon gan the cho user khac user demo mac dinh.
--    Xem danh sach user: SELECT id, email, full_name FROM users;
-- 4. Chay script nay bang 1 trong 2 cach:
--    a) docker exec -i unipark-postgres psql -U unipark -d unipark < scripts/insert-rfid-card.sql
--    b) Mo file, copy nguyen cau INSERT, dan vao psql/GUI (TablePlus, DBeaver,...) roi chay.
--    (Neu dang dung Postgres da deploy vd Neon, thay bang:
--     psql "<connection-string>?sslmode=require" -f scripts/insert-rfid-card.sql)

INSERT INTO rfid_cards (id, card_uid, user_id, is_active, created_at, updated_at)
VALUES (
  gen_random_uuid(),
  'TEST_CARD_UID_REPLACE_ME',
  (SELECT id FROM users WHERE email = 'sinhvien.demo@unipark.edu.vn'),
  true,
  now(),
  now()
);

-- Kiem tra lai sau khi insert:
-- SELECT * FROM rfid_cards WHERE card_uid = 'TEST_CARD_UID_REPLACE_ME';
