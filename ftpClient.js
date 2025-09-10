import ftp from 'basic-ftp';

/**
 * Conecta al servidor FTP y devuelve el cliente conectado.
 * @returns {ftp.Client} cliente FTP conectado
 */
export async function conectarFTP() {
  const client = new ftp.Client();
  client.ftp.verbose = true; // Opcional: muestra logs útiles en consola

  try {
    await client.access({
      host: '192.168.200.241',    
      port: 21,                 // Puerto del servidor FTP
      user: 'amfays',      // Usuario 
      password: 'Pass.123',    // Contraseña 
      secure: false             // FTPS si usás conexión segura
    });

    console.log('✅ Conexión FTP exitosa');
    return client;

  } catch (error) {
    console.error('❌ Error al conectar al FTP:', error.message);
    client.close();
    throw error;
  }
}
