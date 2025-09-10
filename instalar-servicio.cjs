const { Service } = require('node-windows');

// Configuración del servicio
const svc = new Service({
  name: 'DescargaMasivaValuarte',
  description: 'Web para descargar legajos cargando un CSV',
  script: 'E:\\lectorCsvValuarte\\server.js', // Ruta absoluta a tu archivo
  nodeOptions: [
    '--harmony',
    '--max_old_space_size=4096'
  // =============================
  // Comandos para usar este script:
  //
  // Instalar el servicio:
  //    node instalar-servicio.cjs
  //
  // Desinstalar el servicio (nombre: DescargaMasivaValuarte):
  //    node instalar-servicio.cjs uninstall
  //
  // Si no se desinstala, puedes forzar la eliminación manual así:
  //
  // 1. Abre PowerShell como Administrador.
  // 2. Ejecuta estos comandos:
  //      Stop-Service -Name "DescargaMasivaValuarte" -Force
  //      sc.exe delete DescargaMasivaValuarte
  // =============================
  ]
});

// Desinstalar el servicio si se pasa el argumento "uninstall"
if (process.argv.includes('uninstall')) {
  svc.on('uninstall', () => {
    if (!svc.exists) {
      console.log('🗑️  Servicio desinstalado correctamente o no existía.');
    } else {
      console.log('⚠️  El servicio aún existe. Puede que necesites permisos de administrador o detenerlo manualmente.');
    }
  });
  svc.on('alreadyuninstalled', () => {
    console.log('ℹ️  El servicio ya estaba desinstalado.');
  });
  svc.on('error', (err) => {
    console.error('❌ Error al desinstalar el servicio:', err.message || err);
    console.log('Prueba eliminarlo manualmente con los comandos indicados arriba.');
  });
  svc.uninstall();
  return;
}

// Instalar el servicio
svc.on('install', () => {
  console.log('✅ Servicio instalado correctamente.');
  svc.start();
});
svc.install();