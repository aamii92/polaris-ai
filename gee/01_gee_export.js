// =====================================================================
//  Polaris AI — Гангийн өгөгдөл татах скрипт (Google Earth Engine Code Editor)
//  code.earthengine.google.com дээр шинэ скрипт үүсгээд энэ кодыг бүтнээр нь хуулж тавина.
//
//  Сум бүр × MODIS-ийн 16 хоногийн үе бүрээр (4-р сарын эхнээс 9-р сарын сүүл хүртэл,
//  жилд 12 үе) дараах дундаж утгуудыг гаргана:
//    ndvi        – MODIS MOD13Q1 NDVI (цас/үүлтэй пикселийг хасаж, зөвхөн бэлчээр/сөөг/тариалангийн талбайн пиксел)
//    ndvi_all    – газрын бүрхэвчийн маскгүй NDVI (говийн сумдад нөөц болгон)
//    valid_frac  – сумын нутгийн хэдэн хувь нь хүчинтэй пиксел байсан (0–1)
//    p30,p60,p90 – тухайн үеийн төгсгөлөөс өмнөх 30/60/90 хоногийн хур тунадасны нийлбэр (мм, ERA5-Land)
//    t2m         – 16 хоногийн дундаж агаарын температур (°C, ERA5-Land)
//    swvl1       – 16 хоногийн дундаж хөрсний чийг, 0–7 см (м³/м³, ERA5-Land)
//
//  АЛХАМ: эхлээд TEST_MODE = true байхаар Run дар → Console-ийг шалга →
//         дараа нь TEST_MODE = false болгоод дахин Run → Tasks табаас бүх task-ийг Run дарна.
// =====================================================================

// ---------------------- ТОХИРГОО ----------------------
// HDX-ээс татаж, asset болгон upload хийсэн сумын хилийн замыг энд бичнэ.
// (Assets табаас тухайн asset дээр дарахад "Table ID" гэж харагдана.)
var SOUMS_ASSET = 'projects/polaris-ai-2026/assets/mng_admin2';

// HDX-ийн файлыг upload хийж амжаагүй бол true болгож, GEE-д бэлэн байгаа FAO GAUL-ийг
// түр ашиглаж болно (2015 оны хил, сумын нэр англиар; эцсийн хувилбарт HDX-ийг ашиглах нь дээр).
var USE_GAUL = false;

var START_YEAR = 2001;
var END_YEAR   = 2026;      // 2026 нь загвар огт хараагүй "бодит туршилтын" жил болно
var DRIVE_FOLDER = 'polaris_gee';
var SCALE = 500;            // метр. 250 бол илүү нарийн боловч удаан, timeout өгөх магадлалтай
var TEST_MODE = true;       // эхлээд true → шалгаад false болго
// --------------------------------------------------

var soums = USE_GAUL
  ? ee.FeatureCollection('FAO/GAUL/2015/level2').filter(ee.Filter.eq('ADM0_NAME', 'Mongolia'))
  : ee.FeatureCollection(SOUMS_ASSET);

print('Сумын тоо:', soums.size());
print('Эхний сумын талбарууд (ID, нэр):', soums.first().toDictionary());
Map.centerObject(soums, 5);
Map.addLayer(soums.style({color: '1f4e79', fillColor: '00000000', width: 1}), {}, 'Сумын хил');

// Газрын бүрхэвчийн маск (MODIS MCD12Q1, IGBP ангилал, 2020 он):
// 6,7 сөөг; 8,9 саванн; 10 бэлчээр; 12 тариалан; 14 тариалан/байгалийн холимог → 1, бусад (ой, элс, ус, хот) → 0
var lc = ee.ImageCollection('MODIS/061/MCD12Q1')
  .filterDate('2020-01-01', '2021-01-01').first().select('LC_Type1');
var lcMask = lc.remap([6, 7, 8, 9, 10, 12, 14], [1, 1, 1, 1, 1, 1, 1], 0);

var modis = ee.ImageCollection('MODIS/061/MOD13Q1');
var era   = ee.ImageCollection('ECMWF/ERA5_LAND/DAILY_AGGR');

// Тухайн огнооноос өмнөх n хоногийн хур тунадасны нийлбэр, мм
function precipSum(end, days) {
  return era.filterDate(end.advance(-days, 'day'), end)
    .select('total_precipitation_sum').sum().multiply(1000);
}

// Нэг MODIS 16 хоногийн зургийг бүх хувьсагчтай нэг зураг болгоно
function periodImage(img) {
  var start = ee.Date(img.get('system:time_start'));
  var end = start.advance(16, 'day');

  // SummaryQA: 0 = сайн, 1 = дунд зэрэг, 2 = цас/мөс, 3 = үүлтэй → зөвхөн 0, 1-ийг авна
  var good = img.select('SummaryQA').lte(1).unmask(0);
  var ndviRaw = img.select('NDVI').multiply(0.0001);
  var ndvi = ndviRaw.updateMask(good.and(lcMask)).rename('ndvi');
  var ndviAll = ndviRaw.updateMask(good).rename('ndvi_all');
  var validFrac = good.and(lcMask).rename('valid_frac');

  var eraPeriod = era.filterDate(start, end);
  var t2m = eraPeriod.select('temperature_2m').mean().subtract(273.15).rename('t2m');
  var swvl1 = eraPeriod.select('volumetric_soil_water_layer_1').mean().rename('swvl1');

  return ee.Image.cat([
      ndvi, ndviAll, validFrac,
      precipSum(end, 30).rename('p30'),
      precipSum(end, 60).rename('p60'),
      precipSum(end, 90).rename('p90'),
      t2m, swvl1
    ]).set({
      year: start.get('year'),
      doy: start.getRelative('day', 'year').add(1),
      date: start.format('YYYY-MM-dd')
    });
}

// Нэг зургийг бүх сумаар дундажлах
function reduceToSoums(im, fc) {
  return im.reduceRegions({
    collection: fc,
    reducer: ee.Reducer.mean(),
    scale: SCALE,
    tileScale: 4
  }).map(function (f) {
    return f.setGeometry(null).set({
      year: im.get('year'), doy: im.get('doy'), date: im.get('date')
    });
  });
}

// Нэг жилийн бүх үе (4/1 – 10/15 хооронд эхэлсэн 16 хоногийн composite-ууд)
function yearTable(y) {
  var imgs = modis
    .filterDate(ee.Date.fromYMD(y, 4, 1), ee.Date.fromYMD(y, 10, 16))
    .map(periodImage);
  return ee.FeatureCollection(imgs.map(function (im) {
    return reduceToSoums(ee.Image(im), soums);
  })).flatten();
}

if (TEST_MODE) {
  // 2023 оны 7-р сарын нэг үе, эхний 3 сум дээр туршина
  var testImg = periodImage(modis.filterDate('2023-07-01', '2023-07-20').first());
  Map.addLayer(testImg.select('ndvi').clip(soums.geometry().bounds()),
    {min: 0, max: 0.6, palette: ['8c510a', 'f6e8c3', '5ab4ac', '01665e']}, 'NDVI 2023-07 (маскласан)');
  print('Туршилтын үр дүн (3 сум):', reduceToSoums(testImg, soums.limit(3)));
  print('2023 онд хэдэн үе байгаа вэ (12 байх ёстой):',
    modis.filterDate('2023-04-01', '2023-10-16').size());
} else {
  for (var y = START_YEAR; y <= END_YEAR; y++) {
    Export.table.toDrive({
      collection: yearTable(y),
      description: 'polaris_' + y,
      folder: DRIVE_FOLDER,
      fileNamePrefix: 'polaris_' + y,
      fileFormat: 'CSV'
    });
  }
  print('Tasks таб руу орж ' + (END_YEAR - START_YEAR + 1) + ' task бүрийн "Run"-ийг дарна уу.');
}
