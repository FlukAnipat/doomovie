-- Apply after 037 and deploy the expanded style allowlist in the same release.
-- Additive catalogue only: never modify old prices, owned items or equipped codes.
alter table private.cosmetic_items drop constraint cosmetic_items_style_check;
alter table private.cosmetic_items add constraint cosmetic_items_style_check check(style in (
  'mint','sky','gold','violet','glow','shine','rose','amber','coral','ice','emerald',
  'midnight','aurora','sunset','royal','ruby','frost','celestial','ember','ripple','starlight','prism'));
insert into private.cosmetic_items(code,name,kind,style,price,min_level) values
('color_rose','ชื่อสีโรสควอตซ์','color','rose',100,1),
('color_amber','ชื่อสีอำพัน','color','amber',100,1),
('color_coral','ชื่อสีปะการัง','color','coral',120,2),
('color_ice','ชื่อสีไอซ์บลู','color','ice',120,2),
('color_emerald','ชื่อสีมรกต','color','emerald',150,3),
('color_midnight','ชื่อสีมิดไนต์','color','midnight',150,3),
('color_sunset','ชื่อสีซันเซ็ต','color','sunset',180,4),
('color_aurora','ชื่อสีออโรร่า','color','aurora',200,5),
('frame_aurora','กรอบออโรร่า','frame','aurora',250,3),
('frame_sunset','กรอบแสงตะวัน','frame','sunset',250,3),
('frame_ruby','กรอบอัญมณีทับทิม','frame','ruby',300,4),
('frame_frost','กรอบเกล็ดน้ำแข็ง','frame','frost',300,4),
('frame_royal','กรอบมงกุฎม่วงทอง','frame','royal',400,6),
('frame_ember','กรอบเปลวอำพัน','frame','ember',400,6),
('frame_celestial','กรอบดวงดาว','frame','celestial',500,8),
('frame_prism','กรอบคริสตัลปริซึม','frame','prism',600,10),
('effect_aurora','แสงออโรร่ารอบชื่อ','effect','aurora',200,3),
('effect_ripple','ระลอกแสงใต้ชื่อ','effect','ripple',200,3),
('effect_frost','ละอองน้ำแข็ง','effect','frost',250,4),
('effect_ember','ประกายเปลวไฟ','effect','ember',250,4),
('effect_starlight','ประกายดาวใต้ชื่อ','effect','starlight',300,5),
('effect_prism','แสงเหลื่อมปริซึม','effect','prism',350,6),
('effect_royal','เส้นแสงราชัน','effect','royal',400,7),
('effect_celestial','แสงหายใจดวงดาว','effect','celestial',500,8)
on conflict(code) do nothing;
