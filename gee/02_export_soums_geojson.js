// Сумын хилийг вэб газрын зурагт зориулж хялбарчлаад GeoJSON болгон Drive руу экспортлох.
// Code Editor дээр шинэ скрипт үүсгээд энэ кодыг тавиад Run → Tasks → RUN.
// Гарсан soums.geojson файлыг төслийн frontend/public/ хавтсанд хуулна.

var SOUMS_ASSET = 'projects/polaris-ai-2026/assets/mng_admin2';

var soums = ee.FeatureCollection(SOUMS_ASSET).map(function (f) {
  return f.simplify(500)   // 500 м-ийн нарийвчлалтай хялбарчлах → файл жижиг, хурдан ачаална
    .select(['adm2_pcode', 'adm2_name1', 'adm1_name1'], ['soum_id', 'soum_name', 'aimag_name']);
});

print('Сумын тоо:', soums.size());
Map.addLayer(soums, {color: 'e07a1f'}, 'Хялбарчилсан хил');
Map.centerObject(soums, 5);

Export.table.toDrive({
  collection: soums,
  description: 'soums_geojson',
  folder: 'polaris_gee',
  fileNamePrefix: 'soums',
  fileFormat: 'GeoJSON'
});
