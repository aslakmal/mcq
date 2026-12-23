let detailsChartInstance = null;

// Custom Chart.js inline label plugin (Disables tooltips & draws values directly)
const inlineScorePlugin = {
  id: 'inlineScorePlugin',
  afterDatasetsDraw(chart) {
    const { ctx } = chart;
    chart.data.datasets.forEach((dataset, datasetIndex) => {
      const meta = chart.getDatasetMeta(datasetIndex);
      if (meta.hidden) return;

      meta.data.forEach((element, index) => {
        const score = dataset.data[index];
        if (score === null || score === undefined) return;

        const { x, y } = element;
        const text = String(score);

        ctx.save();
        ctx.font = 'bold 11px sans-serif';
        ctx.textBaseline = 'middle';

        // Display outside for scores < 10, inside for scores >= 10
        if (score < 10) {
          ctx.fillStyle = '#2d3748';
          ctx.textAlign = 'left';
          ctx.fillText(text, x + 6, y);
        } else {
          ctx.fillStyle = '#ffffff';
          ctx.textAlign = 'right';
          ctx.fillText(text, x - 8, y);
        }

        ctx.restore();
      });
    });
  }
};
let viewtype;
/**
 * Triggered by <button onclick="openDetails('${key}')">
 */
async function openDetails(studentId, schoolId, local = true) {
  const popup = document.getElementById('detailsPopup');
  if (!popup) {
    console.error("Popup element #detailsPopup not found.");
    return;
  }

  // Show modal
  popup.classList.add('active');
  //popup.style.display = 'flex';
  try {
    if (!schoolId) {
      alertbox("Missing 'school' parameter.", "error");
      return;
    }

    let student = null;

    if (local) {
      viewtype='local';
      // Read from IndexedDB using the school sync engine instance or direct IDB connection
      student = await fetchStudentFromIDB(schoolId, studentId);
    } else {
      const path = `schools/${schoolId}/students/${studentId}`;
      const studentRef = db.ref(path);
      try {
        db.goOnline();
        const snapshot = await studentRef.once('value');
        student = snapshot.val();
        if (student) {
          student.d = await syncEngine.decryptField(student.d)
          student.g = await syncEngine.decryptField(student.g)
          student = syncEngine.unmapFromFirebase('students', student);
          await saveStudentToIndexedDB(student);
        }
      } catch (err) {
        console.error("Error fetching single student from Firebase:", err);
      } finally {
        db.goOffline();
      }
    }
    if (student) {

      renderPersonalData(student);
      initExamChartView(student.exam || {})
     // renderExamChart(student.exam || {});
    } else {
      alert("Student record not found.");
      closeDetails();
    }

  } catch (err) {
    console.error("Error opening student details:", err);
  }
}

function closeDetails() {
  const popup = document.getElementById('detailsPopup');
  if (popup) {
    popup.classList.remove('active');
  }
}

// Read student record directly from IndexedDB
function fetchStudentFromIDB(school, id) {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(`SIS_${school}`);
    req.onsuccess = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains('students')) return resolve(null);
      const tx = db.transaction('students', 'readonly');
      const store = tx.objectStore('students');
      const getReq = store.get(id);
      getReq.onsuccess = () => resolve(getReq.result);
      getReq.onerror = () => reject(getReq.error);
    };
    req.onerror = () => reject(req.error);
  });
}

// Helper to convert camelCase keys (e.g., "name", "fatherNic") to Title Case ("Full Name", "Father Nic")
function camelToTitle(str) {
  return str
    // Insert a space before capital letters
    .replace(/([A-Z])/g, ' $1')
    // Capitalize the first character
    .replace(/^./, (match) => match.toUpperCase())
    // Clean up specific abbreviations if needed
    .replace(/\bNic\b/gi, 'NIC')
    .replace(/\bNo\b/gi, 'No.');
}

// Dynamic Personal Data Renderer
function renderPersonalData(data) {
  console.log(data)
  const container = document.getElementById('popupGridContainer');
  if (!container) return;

  const skipFields = new Set([
    'photoUrl', 'exam', 'updatedAt', 'updatedBy',
    'isDeleted', 'id', 'key', 'isPaid', 'classFee', 'paidAt',
    'todayAtt', 'H'
  ]);

  // 1. Handle Profile Photo separately
  const avatarImg = document.getElementById('popupAvatar');
  if (avatarImg) {
    if (data.photoUrl && data.photoUrl.trim() !== '') {
      avatarImg.src = getFullCloudinaryUrl(data.photoUrl);
      avatarImg.style.display = 'block';
    } else {
      avatarImg.src = 'img/user.svg';
    }
  }

  // 2. Clear old dynamic cards
  container.innerHTML = '';

  // 3. Parse and Render Today's Attendance Status Card First
  let attendanceStatusText = 'Not checked in today';
  let iconHtml = `<span style="color: #e53935; margin-right: 6px; font-size: 1.1em;">✖</span>`; // Red close icon

  if (data.todayAtt && typeof data.todayAtt === 'string') {
    const match = data.todayAtt.match(/^(.*?)\[(\d+):(.*?)\]$/);
    console.log(match)
    if (match) {
      const recordedDate = match[1];          // e.g., "11:12"
      const timestamp = Number(match[2]);     // e.g., 1794468259871
      const className = match[3];             // e.g., "6A"

      // Format today's date as "MM:DD"
      const now = new Date();
      const month = String(now.getMonth() + 1);
      const day = String(now.getDate());
      const currentDate = `${month}:${day}`;
      console.log(recordedDate + "===" + currentDate)
      if (recordedDate === currentDate) {
        const timeString = new Date(timestamp).toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit'
        });

        attendanceStatusText = `Visited ${className} at ${timeString}`;
        iconHtml = `<span style="color: #43a047; margin-right: 6px; font-size: 1.1em;">✔</span>`; // Green check icon
      }
    }
  }

  // Insert the Attendance Status card with the icon placed before the text
  const attendanceCardHtml = `
      <div class="info-card">
        <label>Today's Attendance</label>
        <span style="display: flex; align-items: center;">
          ${iconHtml}
          <span>${attendanceStatusText}</span>
        </span>
      </div>
    `;
  container.insertAdjacentHTML('afterbegin', attendanceCardHtml);

  // 4. Dynamically generate cards for all remaining non-empty fields
  Object.keys(data).forEach((key) => {
    if (skipFields.has(key)) return;

    const value = data[key];

    if (value !== undefined && value !== null && String(value).trim() !== '') {
      const formattedLabel = camelToTitle(key);
      const isStatusDropdown =
  viewtype === 'local' &&
  (key === 'status' || formattedLabel.toLowerCase() === 'status');

const contentHtml = isStatusDropdown
  ? `
      <select class="status-select" data-prev-value="${value}" style="
        border: 1px solid #eee;
        padding: 5px;
        outline: none;
      ">
        <option value="pending" ${value === 'pending' ? 'selected' : ''}>pending</option>
        <option value="accept" ${value === 'accept' ? 'selected' : ''}>accept</option>
        <option value="reject" ${value === 'reject' ? 'selected' : ''}>reject</option>
      </select>
    `
  : `<span>${value}</span>`;

const cardHtml = `
  <div class="info-card" data-field="${key}">
    <label>${formattedLabel}</label>
    ${contentHtml}
  </div>
`;
      container.insertAdjacentHTML('beforeend', cardHtml);

      if (isStatusDropdown) {
        const selectEl = container.lastElementChild.querySelector('.status-select');
        selectEl.addEventListener('change', async (e) => {
          const selected = e.target.value;
          const prevValue = e.target.dataset.prevValue || 'pending';
          const recordRef = db.ref(`schools/${schoolId}/students/${data.id}`);

          if (selected === 'accept') {
            const ok = confirm('accept student?');
            if (!ok) {
              e.target.value = prevValue;
              return;
            }

            try {
              db.goOnline();
              // Resolve mapped key if syncEngine maps 'status', otherwise 'status'
              const mappedStatusKey = window.syncEngine?.mapToFirebase
                ? Object.keys(syncEngine.mapToFirebase('students', { status: '' }))[0] || 'status'
                : 'status';

              await recordRef.update({
                [mappedStatusKey]: null,
                A: firebase.database.ServerValue.TIMESTAMP
              });

              // Remove the status card from the DOM since status is cleared on acceptance
              e.target.closest('.info-card')?.remove();
              delete data.status;
              //data.A=Date.now();
              //firebase.database.ServerValue.TIMESTAMP;
              if (window.syncEngine?.saveToIDB) {
                await syncEngine.saveToIDB('students', {
                  id: data.id,
                  ...data,
                  updatedAt: Date.now()
                });
              }

              alertbox('Student accepted', 'success');
            } catch (err) {
              console.error(err);
              e.target.value = prevValue;
              alertbox('Failed to accept student: ' + err.message, 'error');
            } finally {
              db.goOffline();
            }
          } else if (selected === 'reject') {
            const ok = confirm('reject student?');
            if (!ok) {
              e.target.value = prevValue;
              return;
            }

            try {
              db.goOnline();
              await recordRef.remove();

              // Remove the entire student container/card from UI if present
              container.closest('.student-card')?.remove();
              container.innerHTML = '';

              alertbox('Student rejected and removed', 'success');
              await syncEngine.syncStudents();
            } catch (err) {
              console.error(err);
              e.target.value = prevValue;
              alertbox('Failed to reject student: ' + err.message, 'error');
            } finally {
              db.goOffline();
            }
          } else {
            e.target.dataset.prevValue = selected;
          }
        });
      }
    }
  });
}

async function renderExamChart2(examData = {}) {
  const subjectIdsSet = new Set();
  const schoolData = await getSetting();

  // Safety check for exams types
  const examTypes = schoolData?.exams?.types || {};
  const examSubjects = schoolData?.exams?.subjects || {};

  // 1. Collect all unique subject IDs across all dynamic exam types
  Object.keys(examTypes).forEach(semKey => {
    const semesterObj = examData[semKey];
    if (semesterObj && typeof semesterObj === 'object') {
      Object.keys(semesterObj).forEach(subId => {
        subjectIdsSet.add(String(subId));
      });
    }
  });

  const subjectList = Array.from(subjectIdsSet);
  const labels = subjectList.map(id => examSubjects[id] || `Subject ${id}`);

  const getScore = (semKey, subId) => {
    if (!examData || !examData[semKey]) return '';
    const score = examData[semKey][subId] ?? examData[semKey][Number(subId)];
    return score !== undefined && score !== null ? Number(score) : "";
  };

  const ctx = document.getElementById('popupScoresChart').getContext('2d');

  // Helper function to create a horizontal linear gradient
  const createGradient = (colorStart, colorEnd) => {
    const gradient = ctx.createLinearGradient(0, 0, ctx.canvas.width, 0);
    gradient.addColorStop(0, colorStart);
    gradient.addColorStop(1, colorEnd);
    return gradient;
  };

  // Predefined gradient color pairs (start color -> end color)
  const colorPalette = [
    { start: '#3b82f6', end: '#1d4ed8' },
    { start: '#22c55e', end: '#15803d' },
    { start: '#f97316', end: '#c2410c' },
    { start: '#14b8a6', end: '#0f766e' },
    { start: '#ef4444', end: '#b91c1c' },
    { start: '#a855f7', end: '#7e22ce' },
    { start: '#ec4899', end: '#be185d' },
    { start: '#1e3a8a', end: '#0f172a' },
    { start: '#78716c', end: '#44403c' },
    { start: '#831843', end: '#500724' }
  ];

  // 2. Dynamically build datasets (automatically skipping empty exam types)
  const datasets = [];
  let colorIndex = 0;

  Object.entries(examTypes).forEach(([semKey, semLabel]) => {
    const scores = subjectList.map(id => getScore(semKey, id));

    // Check if this exam type has at least one valid score
    const hasScores = scores.some(score => score !== "");

    // Skip this exam type if there are no scores recorded
    if (!hasScores) return;

    const palette = colorPalette[colorIndex % colorPalette.length];
    const barGradient = createGradient(palette.start, palette.end);

    datasets.push({
      label: semLabel,
      data: scores,
      backgroundColor: barGradient,
      borderRadius: 1,        // 5px rounded corners
      borderSkipped: false    // Rounds all corners evenly
    });

    colorIndex++;
  });

  if (detailsChartInstance) {
    detailsChartInstance.destroy();
  }

  detailsChartInstance = new Chart(ctx, {
    type: 'bar',
    data: {
      labels: labels,
      datasets: datasets
    },
    plugins: [inlineScorePlugin],
    options: {
      indexAxis: 'y',
      responsive: true,
      maintainAspectRatio: false,
      scales: {
        x: {
          beginAtZero: true,
          max: 100,
          title: { display: true, text: 'Marks' }
        },
        y: {
          categoryPercentage: 1.0,
          barPercentage: 0.9,
          ticks: {
            autoSkip: false,
            font: {
              size: 11
            },
            callback: function (value, index) {
              let label = this.getLabelForValue(value);
              if (label.length > 6) {
                let mid = Math.floor(label.length / 2);
                return [label.substring(0, mid), label.substring(mid)];
              }
              return label;
            }
          },
          grid: {
            display: true,
            drawBorder: false,
            color: 'rgba(200, 200, 200)'
          }
        }
      },
      plugins: {
        legend: {
          position: 'top',
          labels: {
            boxWidth: 15,
            padding: 15,
            font: {
              size: 12,
              weight: 'bold'
            }
          },
          onHover: (e, legendItem, legend) => {
            legend.chart.canvas.style.cursor = 'pointer';
          },
          onLeave: (e, legendItem, legend) => {
            legend.chart.canvas.style.cursor = 'default';
          }
        },
        tooltip: {
          enabled: true,
          callbacks: {
            title: (context) => {
              const index = context[0].dataIndex;
              return subjectList.map(id => examSubjects[id] || `Subject ${id}`)[index];
            }
          }
        }
      }
    }
  });
}

async function saveStudentToIndexedDB(studentData, profileUrl) {
  if (!studentData) return;

  const studentId = studentData.id || studentData.studentId || studentData.uid;
  if (!studentId) return;

  const DB_NAME = "SchoolPWA_DB";
  const STORE_NAME = "students";

  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);

    request.onupgradeneeded = (e) => {
      const dbInstance = e.target.result;
      if (!dbInstance.objectStoreNames.contains(STORE_NAME)) {
        dbInstance.createObjectStore(STORE_NAME, { keyPath: "id" });
      }
    };

    request.onsuccess = (e) => {
      const dbInstance = e.target.result;
      const transaction = dbInstance.transaction(STORE_NAME, "readwrite");
      const store = transaction.objectStore(STORE_NAME);

      const record = {
        id: String(studentId),
        name: studentData.name || studentData.fullName || 'Unknown Student',
        photoUrl: studentData.photoUrl || studentData.photo || '',
        url: profileUrl // <-- Save the exact URL used to load this profile
      };

      const putRequest = store.put(record);
      putRequest.onsuccess = () => resolve();
      putRequest.onerror = (err) => reject(err.target.error);
      transaction.oncomplete = () => dbInstance.close();
    };

    request.onerror = (err) => reject(err.target.error);
  });
}



const MAX_DEFAULT_EXAMS = 3;

const EXAM_COLOR_PALETTE = [
  { start: '#3b82f6', end: '#1d4ed8' },
  { start: '#22c55e', end: '#15803d' },
  { start: '#f97316', end: '#c2410c' },
  { start: '#14b8a6', end: '#0f766e' },
  { start: '#ef4444', end: '#b91c1c' },
  { start: '#a855f7', end: '#7e22ce' },
  { start: '#ec4899', end: '#be185d' },
  { start: '#1e3a8a', end: '#0f172a' },
  { start: '#78716c', end: '#44403c' },
  { start: '#831843', end: '#500724' }
];

function getAvailableExamTypes(examData = {}, examTypes = {}) {
  return Object.entries(examTypes).filter(([semKey]) => {
    const semesterObj = examData?.[semKey];
    if (!semesterObj || typeof semesterObj !== 'object') return false;

    return Object.values(semesterObj).some(
      val => val !== undefined && val !== null && val !== '' && !Number.isNaN(Number(val))
    );
  });
}

async function initExamChartView(examData = {}) {
  const schoolData = await getSetting();
  const examTypes = schoolData?.exams?.types || {};
  const availableEntries = getAvailableExamTypes(examData, examTypes);
  const listEl = document.getElementById('examTitleCheckboxes');

  listEl.innerHTML = '';

  if (availableEntries.length === 0) {
    if (detailsChartInstance) {
      detailsChartInstance.destroy();
      detailsChartInstance = null;
    }
    listEl.innerHTML = '<p>No exam scores available.</p>';
    return;
  }

  const getSelectedKeys = () =>
    [...listEl.querySelectorAll('input[type="checkbox"]:checked')].map(b => b.value);

    const syncChart = async () => {
      const selectedKeys = getSelectedKeys();
      syncSwatchColors(listEl, selectedKeys, EXAM_COLOR_PALETTE);
      await renderExamChart(examData, selectedKeys, schoolData);
    };

  availableEntries.forEach(([semKey, semLabel], idx) => {
    const id = `exam-opt-${semKey}`;
    const palette = EXAM_COLOR_PALETTE[idx % EXAM_COLOR_PALETTE.length];

    const label = document.createElement('label');
    label.htmlFor = id;

    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.id = id;
    checkbox.value = semKey;
    checkbox.checked = idx < MAX_DEFAULT_EXAMS; // Up to 3 checked by default

    checkbox.addEventListener('change', (e) => {
      const checkedBoxes = [...listEl.querySelectorAll('input[type="checkbox"]:checked')];

      // Prevent unchecking the last remaining title so the chart isn't left blank
      if (checkedBoxes.length === 0) {
        e.target.checked = true;
        return;
      }

      syncChart();
    });

    const swatch = document.createElement('span');
    swatch.style.background = palette.start;
    swatch.style.display = 'inline-block';
    swatch.style.width = '20px';
    swatch.style.height = '20px';
    swatch.style.borderRadius = '2px';
    swatch.style.marginRight = '6px';

    const text = document.createElement('span');
    text.textContent = semLabel;

    label.append(checkbox, swatch, text);
    listEl.appendChild(label);
  });

  await renderExamChart(examData, getSelectedKeys(), schoolData);
}

async function renderExamChart(examData = {}, selectedSemKeys = null, cachedSchoolData = null) {
  const schoolData = cachedSchoolData || (await getSetting());
  const examTypes = schoolData?.exams?.types || {};
  const examSubjects = schoolData?.exams?.subjects || {};

  const activeKeys = Array.isArray(selectedSemKeys)
    ? selectedSemKeys.filter(key => key in examTypes)
    : Object.keys(examTypes).slice(0, MAX_DEFAULT_EXAMS);

  const subjectIdsSet = new Set();
  activeKeys.forEach(semKey => {
    const semesterObj = examData?.[semKey];
    if (semesterObj && typeof semesterObj === 'object') {
      Object.keys(semesterObj).forEach(subId => subjectIdsSet.add(String(subId)));
    }
  });

  const subjectList = Array.from(subjectIdsSet);
  const labels = subjectList.map(id => examSubjects[id] || `Subject ${id}`);

  const getScore = (semKey, subId) => {
    const score = examData?.[semKey]?.[subId] ?? examData?.[semKey]?.[Number(subId)];
    return score !== undefined && score !== null && score !== '' ? Number(score) : '';
  };

  const canvas = document.getElementById('popupScoresChart');
  const ctx = canvas.getContext('2d');

  const createGradient = (colorStart, colorEnd) => {
    const width = canvas.clientWidth || canvas.width || 300;
    const gradient = ctx.createLinearGradient(0, 0, width, 0);
    gradient.addColorStop(0, colorStart);
    gradient.addColorStop(1, colorEnd);
    return gradient;
  };

  const datasets = [];
  let colorIndex = 0;

  activeKeys.forEach(semKey => {
    const semLabel = examTypes[semKey];
    const scores = subjectList.map(id => getScore(semKey, id));
    if (!scores.some(score => score !== '')) return;

    const palette = EXAM_COLOR_PALETTE[colorIndex % EXAM_COLOR_PALETTE.length];
    datasets.push({
      label: semLabel,
      data: scores,
      backgroundColor: createGradient(palette.start, palette.end),
      borderRadius: 1,
      borderSkipped: false
    });
    colorIndex++;
  });

  if (detailsChartInstance) {
    detailsChartInstance.destroy();
  }

  detailsChartInstance = new Chart(ctx, {
    type: 'bar',
    data: { labels, datasets },
    plugins: [inlineScorePlugin],
    options: {
      indexAxis: 'y',
      responsive: true,
      maintainAspectRatio: false,
      scales: {
        x: {
          beginAtZero: true,
          max: 100,
          title: { display: true, text: 'Marks' }
        },
        y: {
          categoryPercentage: 1.0,
          barPercentage: 0.9,
          ticks: {
            autoSkip: false,
            font: { size: 11 },
            callback: function (value) {
              return splitLabelByGrapheme(this.getLabelForValue(value), 6);
            }
          },
          grid: {
            display: true,
            drawBorder: false,
            color: 'rgba(200, 200, 200)'
          }
        }
      },
      plugins: {
        legend: {
          display: false
        },
        tooltip: {
          enabled: true,
          callbacks: {
            title: (context) => labels[context[0].dataIndex]
          }
        }
      }
    }
  });
}

function splitLabelByGrapheme(label, maxLength = 6) {
  if (!label || label.length <= maxLength) return label;

  const clusters =
    typeof Intl !== 'undefined' && Intl.Segmenter
      ? Array.from(new Intl.Segmenter('si', { granularity: 'grapheme' }).segment(label), s => s.segment)
      : Array.from(label);

  if (clusters.length <= 3) return label;

  const mid = Math.floor(clusters.length / 2);
  return [clusters.slice(0, mid).join(''), clusters.slice(mid).join('')];
}

function syncSwatchColors(listEl, activeKeys, colorPalette) {
  const swatchesByKey = new Map();

  // Map each rendered dataset (in the same order as renderExamChart) to its palette
  let colorIndex = 0;
  activeKeys.forEach((semKey) => {
    const checkbox = listEl.querySelector(`input[type="checkbox"][value="${CSS.escape(semKey)}"]`);
    if (!checkbox || !checkbox.checked) return;

    const palette = colorPalette[colorIndex % colorPalette.length];
    swatchesByKey.set(semKey, palette);
    colorIndex++;
  });

  // Update every checkbox swatch to match (or dim unselected ones)
  listEl.querySelectorAll('label').forEach((label) => {
    const checkbox = label.querySelector('input[type="checkbox"]');
    const swatch = checkbox?.nextElementSibling;
    if (!checkbox || !swatch) return;

    const palette = swatchesByKey.get(checkbox.value);
    if (palette) {
      swatch.style.background = palette.start;
      label.style.setProperty('--swatch-start', palette.start);
      label.style.setProperty('--swatch-end', palette.end);
      swatch.style.opacity = '1';
    } else {
      swatch.style.opacity = '0.35';
    }
  });
}
