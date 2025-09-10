// server.js
import express from 'express';
import multer from 'multer';
import csvParser from 'csv-parser';
import fs from 'fs';
import path from 'path';
import ExcelJS from 'exceljs';
import archiver from 'archiver';
import fsExtra from 'fs-extra';
import os from 'os';
import { fileURLToPath } from 'url';

const app = express();
const PORT = 4000;

const __filename = fileURLToPath(import.meta.url); // defino la ruta del archivo actual  usando la nomenclarutra __ de common js pero en ESM
const __dirname = path.dirname(__filename); // Obtengo la ruta contenedora.

const carpetaBase ='E:/Valuarte'; // directorio de FTP VALUARTE.

app.use(express.static('views')); // Le digo a la app Express que use views como front
app.use(express.json());

const upload = multer({ dest: 'uploads/' }); // Configuro Multer para que guarde los csv subidos en esa carpeta de manera temporal
let resultadosCache = []; // creo una variable donde almacenar el  contenido del archivo.


// === NUEVO: Array clientes SSE para progreso ZIP ===
let clientesSSE = [];

// Creo rutas absolutas  usando path.join donde se alacenar'an los logs.
const logsDir = path.join(__dirname, 'logs');
const errorLogPath = path.join(logsDir, 'error-log.txt');
const appLogPath = path.join(logsDir, 'app-log.txt');

// Verifico que los directorios y los archivos para los logs existan:
fsExtra.ensureDirSync(logsDir);
fsExtra.ensureFileSync(errorLogPath);
fsExtra.ensureFileSync(appLogPath);

//Defino el tamaño maximo que tendra el log (10 MB) 

const MAX_LOG_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB

// Funacion para devolver la fecha y hora en formato iso

function timestamp() {
  return new Date().toISOString();
}

function writeAppLog(mensaje) {
  try {
    const stats = fs.existsSync(appLogPath) ? fs.statSync(appLogPath) : null; // Si existe, obtiene la info del archivo (tamaño, etc.).
    if (stats && stats.size > MAX_LOG_SIZE_BYTES) { // Si el archivo existe y su tamaño es mayor que MAX_LOG_SIZE_BYTES
      fs.truncateSync(appLogPath, 0); // lo trunca
    }
    fs.appendFileSync(appLogPath, mensaje, 'utf8'); // si no Añade el texto mensaje al archivo de log de la app usando codificación UTF-8.
  } catch (err) {
    console.error('Error escribiendo en app-log:', err);
  }
}
// redefino conso_log para que tenga el timeStamp
console.log = function(...args) {
  const mensaje = `[${timestamp()}] ${args.join(' ')}\n`;
  writeAppLog(mensaje);
  process.stdout.write(mensaje);
};

console.warn = function(...args) {
  const mensaje = `[${timestamp()}] WARN: ${args.join(' ')}\n`;
  writeAppLog(mensaje);
  process.stderr.write(mensaje);
};

function logError(mensaje) {
  const linea = `[${timestamp()}] ERROR: ${mensaje}\n`;
  try {
    fs.appendFileSync(errorLogPath, linea, 'utf8');
  } catch (err) {
    console.error('Error escribiendo en error-log:', err);
  }
}

// === NUEVO: Endpoint SSE para enviar progreso del ZIP ===
app.get('/progreso-zip', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  clientesSSE.push(res);
  console.log('🔗 Cliente SSE conectado, total:', clientesSSE.length);

  req.on('close', () => {
    clientesSSE = clientesSSE.filter(c => c !== res);
    console.log('❌ Cliente SSE desconectado, total:', clientesSSE.length);
  });
});

// === NUEVO: Función para enviar progreso a todos los clientes SSE conectados ===
function enviarProgreso(mensaje) {
  clientesSSE.forEach(client => {
    client.write(`data: ${mensaje}\n\n`);
  });
}

// POST /upload -- aca se recibe el csv
app.post('/upload', upload.single('csvFile'), async (req, res) => {
  const filePath = req.file.path;
  const legajos = []; // crea el array para almacenar los legajos

  try {
    console.log('📥 Archivo CSV recibido:', req.file.originalname);

    await new Promise((resolve, reject) => { // crea promesa ya que no se puede trabajar con async await con la libreria fs
      fs.createReadStream(filePath) // crea el stream de datos
        .pipe(csvParser({ separator: ';' })) // indica el tipo de separador
        .on('data', (row) => { // para el flujo de stream por cada linea leida-
          if (row.credito) { // si hay un titulo"credito" lo trimea (separa)
            const credito = row.credito.trim();
            console.log('➡️ Crédito leído:', credito); // imprime el credito
            legajos.push(credito); //  pushea el credito dentro de la lista
          }
        })
        .on('end', resolve) // en el fin del flujo del stream de datos resuelve
        .on('error', reject); // si hay error rechaza
    });

    fs.unlinkSync(filePath); // elimina archivo temporal guardado (total_cred_subido)
    console.log('🧹 Archivo temporal eliminado:', filePath); 
    console.log(`📊 Total de créditos leídos: ${legajos.length}`);

    const archivosLocales = await fs.promises.readdir(carpetaBase); // Lee los nombres de archivos y carpetas dentro del directorio carpetaBase
    const nombresLocales = archivosLocales.map(n => n.toLowerCase()); // Convierte todos los nombres a minúsculas, para evitar problemas de comparación por mayúsculas/minúsculas.

    const resultados = legajos.map(legajo => {  //dentro de la constante resultados abre un for each para cada legajo del total_cred 
      const archivo1 = `AMFAYS_${legajo}.pdf`.toLowerCase(); // concatena el prefijo y el sufijo necesario al numero guarado en el listado extraido del total cred ( todo en minuscula para poder comparar con lo que esta en el ftp que fue convertido)
      const archivo2 = `AMFAYS_${legajo}_0.pdf`.toLowerCase();

      console.log(`🔍 Legajo ${legajo}:`); 
      console.log(`   - ${archivo1}: ${nombresLocales.includes(archivo1) ? '✔️' : '❌'}`);
      console.log(`   - ${archivo2}: ${nombresLocales.includes(archivo2) ? '✔️' : '❌'}`);

      return { 
        // devuelve un array de objetos formado de la siguiente manera: 
        //legajo
        //Nombre de los dos archivos
        //Si fueron encontrados (true o false)
        legajo,
        archivo1,
        archivo1Encontrado: nombresLocales.includes(archivo1),
        archivo2,
        archivo2Encontrado: nombresLocales.includes(archivo2)
      };
    });

    resultadosCache = resultados; // llena resultadosCache Con el contenido de resultados
    res.json({ resultados }); // devuelve el array de resultados a la llamada que se hace con la subida del csv
  } catch (error) {
    console.error('❌ Error procesando upload:', error);
    logError(`Error en /upload: ${error.stack || error.message}`);
    res.status(500).send('Error interno del servidor');
  }
});

// GET /descargar-excel 
app.get('/descargar-excel', async (req, res) => { // se crea una url que al invocarla ejecutara el bloque de codigo que genera el reporte de excel
  if (!resultadosCache.length) return res.status(400).send('No hay datos disponibles.'); // si no hay legajos en resultadosCache da un error 400 con el mensaje detallado

  const workbook = new ExcelJS.Workbook(); //sino, crea un libro excell llamado workBook
  const worksheet = workbook.addWorksheet('Resultados'); // crea una hoja dentro del archivo credo previamente utilizando el metodo addWorksheet

  worksheet.columns = [
    { header: 'Préstamo', key: 'prestamo', width: 15 },
    { header: 'Legajo', key: 'legajo', width: 20 },
    { header: 'Documentación', key: 'documentacion', width: 25 },
  ];

  resultadosCache.forEach(r => { // se escribe en el excel recorriendo resultadosCache
    worksheet.addRow({
      prestamo: r.legajo, // acá va el número de préstamo
      legajo: r.archivo1Encontrado ? 'Sí' : 'No',
      documentacion: r.archivo2Encontrado ? 'Sí' : 'No',
    });
  });

  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'); 
  res.setHeader('Content-Disposition', 'attachment; filename="reporte_resultados_ftp.xlsx"'); // envia headers al navegador para indicar que tipo de archivo se debe descargar  y el nombre
  await workbook.xlsx.write(res); // escribe el archivo  xls directamente el el stream de response para no tener que guardarlo en servidor y lo envia directamente al navegador
  res.end(); // finaliza la respuesta HTTP
});

// GET /descargar-archivos con contador de progreso SSE

app.get('/descargar-archivos', async (req, res) => {  // se crea una url que al invocarla ejecutara el bloque de codigo que genera el el ZIP
  if (!resultadosCache.length) return res.status(400).send('Primero subí un CSV.'); // si no hay legajos en resultadosCache da un error 400 con el mensaje detallado
  const carpetaTemp = path.join(os.tmpdir(), 'archivos_locales'); //Se prepara una carpeta temporal para guardar los archivos descargados, devuelve la carpeta temporal del sistema operativo
  await fsExtra.emptyDir(carpetaTemp);// asegura que la carpeta esté vacía (la crea si no existe, o borra lo que haya).
  
  let contador = 0; // abre contador
  
  // Contamos solo los archivos encontrados
  const totalEncontrados = resultadosCache.reduce((acc, r) => acc + (r.archivo1Encontrado + r.archivo2Encontrado), 0);
  
  enviarProgreso(`Preparando descarga de ${totalEncontrados} archivos`);

  for (const r of resultadosCache) {
    // Lista para guardar todos los archivos que debemos procesar
    const archivos = [];
    
    // Solo incluimos los archivos encontrados
    if (r.archivo1Encontrado) {
      archivos.push(r.archivo1);
    }
    if (r.archivo2Encontrado) {
      archivos.push(r.archivo2);
    }

    // Procesamos cada archivo
    for (let i = 0; i < archivos.length; i++) {
      const nombre = archivos[i];
      const origen = path.join(carpetaBase, nombre);
      const destino = path.join(carpetaTemp, nombre);
      
      contador++; // incrementamos contador para cada archivo procesado
      
      try {
        await fsExtra.copy(origen, destino); // copia de origen a destino
        enviarProgreso(`${contador} / ${totalEncontrados} archivos comprimidos...`);  // <-- Envío progreso
        console.log(`✅ Copiado: ${nombre} (${contador}/${totalEncontrados})`);
      } catch (err) {
        console.warn(`❌ Error al copiar ${nombre}:`, err.message);
        logError(`Error copiando ${nombre}: ${err.stack || err.message}`);
        enviarProgreso(`Error copiando ${nombre}`); // también informo el error al cliente
      }
    }
  }
  
  // Generar el archivo Excel con el reporte principal de resultados
  console.log(`📊 Generando Excel con reporte de resultados`);
  const reporteWorkbook = new ExcelJS.Workbook();
  const reporteWorksheet = reporteWorkbook.addWorksheet('Resultados');
  
  reporteWorksheet.columns = [
    { header: 'Préstamo', key: 'prestamo', width: 15 },
    { header: 'Legajo', key: 'legajo', width: 20 },
    { header: 'Documentación', key: 'documentacion', width: 25 },
  ];

  resultadosCache.forEach(r => {
    reporteWorksheet.addRow({
      prestamo: r.legajo,
      legajo: r.archivo1Encontrado ? 'Sí' : 'No',
      documentacion: r.archivo2Encontrado ? 'Sí' : 'No',
    });
  });
  
  // Damos formato
  reporteWorksheet.getRow(1).font = { bold: true };
  
  // Guardamos el Excel de resultados
  const reportePath = path.join(carpetaTemp, 'reporte_resultados_ftp.xlsx');
  await reporteWorkbook.xlsx.writeFile(reportePath);
  console.log(`📝 Reporte Excel de resultados creado`);
  enviarProgreso(`Generado reporte Excel principal`);
  

  const zipPath = path.join(os.tmpdir(), 'resultado_local.zip'); // ruta del zip
  const output = fs.createWriteStream(zipPath); // creo un stream al que se le va mandando el contenido a comprimir
  const archive = archiver('zip', { zlib: { level: 9 } }); // se crea una instancia de ZIP con el nivel de compresion 9

  output.on('close', async () => { // un avez el stream esta cerrado
    console.log(`📁 ZIP creado (${archive.pointer()} bytes)`);
    const nombreZip = 'documentos_y_reporte.zip';
    res.download(zipPath, nombreZip, async () => { // usa download de express para mandarle el zip al cliente
      await fsExtra.remove(carpetaTemp);
      await fsExtra.remove(zipPath);
      console.log('🧹 Archivos temporales eliminados');
      enviarProgreso('✅ ZIP listo para descargar');  // <-- Y aviso que terminó
    });
  });

  archive.on('error', err => {
    console.error('❌ Error al crear ZIP:', err);
    logError(`Error al crear ZIP: ${err.stack || err.message}`);
    res.status(500).send('Error generando ZIP');
    enviarProgreso(`Error al comprimir: ${err.message}`);
  });

  archive.pipe(output);  // conecto el compresor con el archivo ZIP que se va a guardar.
  archive.directory(carpetaTemp, false); //agregás los archivos al ZIP.
  archive.finalize(); // zipeo
});

app.listen(PORT, () => {
  console.log(`🚀 Servidor corriendo en http://localhost:${PORT}`);
});
