// server.js
import express from 'express';
import multer from 'multer';
import csvParser from 'csv-parser';
import fs from 'fs';
import path from 'path';
import { conectarFTP } from './ftpClient.js';
import ExcelJS from 'exceljs';
import archiver from 'archiver';
import fsExtra from 'fs-extra';
import os from 'os';

const app = express();
const PORT = 4006; // puerto de produccion

app.use(express.static('views'));
app.use(express.json());

const upload = multer({ dest: 'uploads/' });
let resultadosCache = [];

// app. post --> aca va la logica cuando se hace un post a la ruta '/upload' a la que va a  apuntar el formulario html

app.post('/upload', upload.single('csvFile'), async (req, res) => { // recibe el csv y devuelve un arroy d eobjetos con el resultado
  const filePath = req.file.path;
  const legajos = []; // crea la variable legajos

  try {
    console.log('📥 Archivo CSV recibido:', req.file.originalname);

    await new Promise((resolve, reject) => { // crea promesa ya que no se puede trabajar con async await con la libreria fs
      fs.createReadStream(filePath) // crea el stream de datos
        .pipe(csvParser({ separator: ';' })) // indica el tipo de separador
        .on('data', (row) => { // para el flujo de stream por cada linea leida->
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
    console.log(`📊 Total de créditos leídos: ${legajos.length}`); // imprime la cantidad de legajos 

    console.log('🌐 Conectando al FTP...');
    const client = await conectarFTP(); // Conecta con el FTP
    const archivosFTP = await client.list('/'); // Lista el directorio asignado
    const nombresFTP = archivosFTP.map(f => f.name.toLowerCase()); // pasa todos los nombres de archivos a minuscula
    console.log(`📁 Archivos listados en el FTP (${nombresFTP.length})`); // imprime cantiad de archivos

    const resultados = legajos.map(legajo => { // abre un for each
      const archivo1 = `AMFAYS_${legajo}.pdf`.toLowerCase(); // concatena el prefijo y el sufijo necesario al numero guarado en el listado extraifo del total cred ( todo en minuscula para poder comparar con lo que esta en el ftp que fue convertido)
      const archivo2 = `AMFAYS_${legajo}_0.pdf`.toLowerCase();

      const encontrado1 = nombresFTP.includes(archivo1); // compara que cada legajo este en el ftp
      const encontrado2 = nombresFTP.includes(archivo2);

      console.log(`🔍 Legajo ${legajo}:`);
      console.log(`   - ${archivo1}: ${encontrado1 ? '✔️' : '❌'}`);
      console.log(`   - ${archivo2}: ${encontrado2 ? '✔️' : '❌'}`);

      return { // en la variable  resultados se guarda on array de objetoas con la siguiente estructura :
        legajo,
        archivo1,
        archivo1Encontrado: encontrado1,
        archivo2,
        archivo2Encontrado: encontrado2
      };
    });

    resultadosCache = resultados; // guarda el contenido de resultados en la variable rresultadosCache
    client.close(); // ciera el ftp
    console.log('✅ FTP cerrado');

    res.json({ resultados }); // devuelve al front un json con el resultado
  } catch (error) {
    console.error('❌ Error procesando upload:', error);
    res.status(500).send('Error interno del servidor');
  }
});

// Descargar reporte en Excel

app.get('/descargar-excel', async (req, res) => { // se crea una url que al invocarla ejecutara el bloque de codigo que genera el reporte de excel
  if (!resultadosCache.length) return res.status(400).send('No hay datos disponibles.'); // si no hay legajos en resultadosCache da un error 400 con el mensaje detallado

  const workbook = new ExcelJS.Workbook(); // sino, crea un libro excell llamado workBook
  const worksheet = workbook.addWorksheet('Resultados'); // crea un ahoja dentro del archivo credo previamente utilizando el metodo addWorksheet

 worksheet.columns = [
  { header: 'Préstamo', key: 'prestamo', width: 15 },
  { header: 'Legajo', key: 'legajo', width: 20 },
  { header: 'Documentación', key: 'documentacion', width: 25 },
];

resultadosCache.forEach(r => {
  worksheet.addRow({
    prestamo: r.legajo,  // acá va el número de préstamo
    legajo: r.archivo1Encontrado ? 'Sí' : 'No',  // Sí o No para legajo
    documentacion: r.archivo2Encontrado ? 'Sí' : 'No',  // Sí o No para documentación
  });

});
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'); // envia headers al navegador para indicar que tipo de archivo se debe descargar  y el nombre
  res.setHeader('Content-Disposition', 'attachment; filename="reporte_resultados_ftp.xlsx"');
  await workbook.xlsx.write(res); // escribe el archivo  xls directamente el el stream de response para no tener que guardarlo en servidor y lo envia directamente al navegador
  res.end(); // finaliza la respuesta HTTP
});

// Generar ZIP y servirlo

app.get('/descargar-archivos-ftp', async (req, res) => { // se crea una url que al invocarla ejecutara el bloque de codigo que genera el el ZIP
  if (!resultadosCache.length) return res.status(400).send('Primero subí un CSV.'); // si no hay legajos en resultadosCache da un error 400 con el mensaje detallado

  const carpetaTemp = path.join(os.tmpdir(), 'archivos_ftp_descarga'); //Se prepara una carpeta temporal para guardar los archivos descargados, devuelve la carpeta temporal del sistema operativo
  await fsExtra.emptyDir(carpetaTemp); // asegura que la carpeta esté vacía (la crea si no existe, o borra lo que haya).
  const client = await conectarFTP(); // conecta con el FTP
 
  for (const r of resultadosCache) { // Recorre cada resultado (cada legajo) del resultadosCache.
    const archivos = [];
    if (r.archivo1Encontrado) archivos.push(r.archivo1); // Si tiene archivo1Encontrado 1 Y 2, lo agrega al array archivos
    if (r.archivo2Encontrado) archivos.push(r.archivo2);

    for (const nombre of archivos) { // por cada archivo (nombre) encontrado -->
      const destino = path.join(carpetaTemp, nombre); // concatena el path temporal con el nombre del archivo para crear su ubicacion dentro de la carpeta temporal
      try {
        await client.downloadTo(destino, nombre); // descarga el pdf y lo resguarda en la carpeta temporal
        console.log(`✅ Descargado: ${nombre}`);
      } catch (err) {
        console.warn(`❌ Error al descargar ${nombre}:`, err.message); // si hay error continua por el try catch
      }
    }
  }

  client.close(); // cierra la coneccion con el cliente FTP

  const zipPath = path.join(os.tmpdir(), 'resultado_ftp.zip'); // se define la ruta del archivo ZIP em eñ disco 
  const output = fs.createWriteStream(zipPath); //  abre un flujo de escritura para al cual enviar el archivo que s eva comprimiendo para que se escriba el disco
  const archive = archiver('zip', { zlib: { level: 9 } }); // se crea una instancia de ZIP con el nivel de compresion

  output.on('close', async () => { //se dispara cuando se termina de escribir el ZIP completo.
    console.log(`📁 ZIP creado (${archive.pointer()} bytes)`); // imprime el peso del zip en consola
    res.download(zipPath, 'resultado_ftp.zip', async () => { //hace que el navegador del usuario descargue el archivo ZIP. // Como es una funcion asincrona la compresion esta definida despues
      await fsExtra.remove(carpetaTemp); // elimina carpetas temporales
      await fsExtra.remove(zipPath);
      console.log('🧹 Archivos temporales eliminados');
    });
  });

  archive.on('error', err => {
    console.error('❌ Error al crear ZIP:', err);
    res.status(500).send('Error generando ZIP');
  });

  archive.pipe(output); // El contenido de archive se guarda envia al flujo para que se escriba el archivo comprimido en el disco
  archive.directory(carpetaTemp, false); // se indica que comrpimir
  archive.finalize(); // ahora s ecomprimen los archivos que estan siendo enviados al flujo de datos 
});

app.listen(PORT, () => {
  console.log(`🚀 Servidor corriendo en http://localhost:${PORT}`);
});
