const form = document.getElementById('uploadForm');
const lista = document.getElementById('listaLegajos');
const resumen = document.getElementById('resumen');
const btnExcel = document.getElementById('btnDescargarExcel');
const btnZip = document.getElementById('btnDescargarZIP');
const loader = document.getElementById('loaderOverlay');
const progresoTexto = document.getElementById('progresoTexto');
const btnPrev = document.getElementById('btnPrev');
const btnNext = document.getElementById('btnNext');

const ITEMS_PER_PAGE = 10;
let currentPage = 1;
let resultadosGlobal = [];

function renderPage(page) {
  lista.innerHTML = '';
  const start = (page - 1) * ITEMS_PER_PAGE;
  const end = start + ITEMS_PER_PAGE;
  const pageItems = resultadosGlobal.slice(start, end);

  pageItems.forEach(r => {
    const li = document.createElement('li');
    li.className = 'list-group-item';

    const e1 = r.archivo1Encontrado;
    const e2 = r.archivo2Encontrado;

    li.innerHTML = `
      <strong>Legajo:</strong> ${r.legajo}<br>
      <span class="${e1 ? 'text-success' : 'text-danger'}">
        📄 ${r.archivo1}: ${e1 ? '✔️ Encontrado' : '❌ No encontrado'}
      </span><br>
      <span class="${e2 ? 'text-success' : 'text-danger'}">
        📄 ${r.archivo2}: ${e2 ? '✔️ Encontrado' : '❌ No encontrado'}
      </span>
    `;
    lista.appendChild(li);
  });

  resumen.textContent = `Página ${page} de ${Math.ceil(resultadosGlobal.length / ITEMS_PER_PAGE)}`;
  btnPrev.disabled = page === 1;
  btnNext.disabled = page === Math.ceil(resultadosGlobal.length / ITEMS_PER_PAGE);
}

btnPrev.addEventListener('click', () => {
  if (currentPage > 1) {
    currentPage--;
    renderPage(currentPage);
  }
});

btnNext.addEventListener('click', () => {
  if (currentPage < Math.ceil(resultadosGlobal.length / ITEMS_PER_PAGE)) {
    currentPage++;
    renderPage(currentPage);
  }
});

form.addEventListener('submit', async (e) => {
  e.preventDefault();

  lista.innerHTML = '';
  resumen.textContent = '';
  btnExcel.classList.add('d-none');
  btnZip.classList.add('d-none');
  btnPrev.disabled = true;
  btnNext.disabled = true;

  const fileInput = form.querySelector('input[name="csvFile"]');
  if (!fileInput.files.length) return alert('Seleccioná un archivo CSV');

  const formData = new FormData();
  formData.append('csvFile', fileInput.files[0]);

  try {
    loader.style.display = 'flex';
    progresoTexto.textContent = 'Procesando CSV...';
    btnExcel.disabled = true;
    btnZip.disabled = true;

    const response = await fetch('/upload', {
      method: 'POST',
      body: formData
    });

    if (!response.ok) {
      const errorText = await response.text();
      alert('Error en el servidor: ' + errorText);
      return;
    }

    const data = await response.json();
    resultadosGlobal = data.resultados || [];

    if (!resultadosGlobal.length) {
      resumen.textContent = 'No se encontraron legajos.';
      return;
    }

    currentPage = 1;
    renderPage(currentPage);

    btnExcel.classList.remove('d-none');
    btnZip.classList.remove('d-none');

  } catch (err) {
    alert('Error en la conexión: ' + err.message);
  } finally {
    loader.style.display = 'none';
    progresoTexto.textContent = '';
    btnExcel.disabled = false;
    btnZip.disabled = false;
  }
});

btnExcel.addEventListener('click', () => {
  loader.style.display = 'flex';
  progresoTexto.textContent = 'Generando Excel...';
  fetch('/descargar-excel')
    .then(response => response.blob())
    .then(blob => {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'reporte_resultados_ftp.xlsx';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    })
    .catch(err => alert('Error descargando Excel: ' + err.message))
    .finally(() => {
      loader.style.display = 'none';
      progresoTexto.textContent = '';
    });
});

btnZip.addEventListener('click', async () => {
  try {
    loader.style.display = 'flex';
    progresoTexto.textContent = 'Esperando compresión...';
    
    // Siempre incluimos el informe detallado
    const descargarTodos = true;
    
    // Abrimos conexión SSE para progreso
    const sse = new EventSource('/progreso-zip');
    sse.onmessage = e => {
      progresoTexto.textContent = e.data;
      // Cuando recibe mensaje final, cerramos SSE y ocultamos loader
      if (e.data.includes('✅ ZIP listo para descargar') || e.data.includes('Error')) {
        sse.close();
        loader.style.display = 'none';
      }
    };
    sse.onerror = () => {
      sse.close();
      loader.style.display = 'none';
    };

    // Siempre incluimos el informe de resultados
    const url = '/descargar-archivos';
    const response = await fetch(url);
    
    if (!response.ok) {
      const text = await response.text();
      alert('Error en el servidor: ' + text);
      loader.style.display = 'none';
      sse.close();
      return;
    }

    const blob = await response.blob();
    const urlBlob = URL.createObjectURL(blob);

    const a = document.createElement('a');
    a.href = urlBlob;
    a.download = 'documentos_y_reporte.zip';
    document.body.appendChild(a);
    a.click();
    a.remove();

    URL.revokeObjectURL(urlBlob);
  } catch (err) {
    alert('Error descargando ZIP: ' + err.message);
    loader.style.display = 'none';
  }
});