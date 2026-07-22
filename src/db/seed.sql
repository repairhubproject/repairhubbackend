-- MVP service categories from the project brief
INSERT INTO service_categories (name, slug) VALUES
  ('Smartphones', 'smartphones'),
  ('Laptops', 'laptops'),
  ('Tablets', 'tablets'),
  ('Desktop Computers', 'desktop-computers'),
  ('Printers', 'printers'),
  ('Refrigerators', 'refrigerators'),
  ('Washing Machines', 'washing-machines'),
  ('Air Conditioners', 'air-conditioners'),
  ('Microwaves', 'microwaves'),
  ('Televisions', 'televisions'),
  ('Generators', 'generators'),
  ('Furniture', 'furniture'),
  ('Plumbing', 'plumbing'),
  ('Electrical Repairs', 'electrical-repairs'),
  ('Carpentry', 'carpentry'),
  ('Automotive', 'automotive')
ON CONFLICT (slug) DO NOTHING;
