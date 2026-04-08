const stage = document.getElementById("artifact-stage");
const artifactIndex = document.getElementById("artifact-index");
const prevButton = document.getElementById("prev-artifact");
const nextButton = document.getElementById("next-artifact");
const cycleButton = document.getElementById("cycle-artifact");

const heroTitle = document.getElementById("hero-title");
const heroSubtitle = document.getElementById("hero-subtitle");
const heroSeries = document.getElementById("hero-series");
const heroSeal = document.getElementById("hero-seal");
const heroDescription = document.getElementById("hero-description");
const heroEdition = document.getElementById("hero-edition");
const heroPlayers = document.getElementById("hero-players");
const heroTime = document.getElementById("hero-time");
const heroNote = document.getElementById("hero-note");
const artifactLongCopy = document.getElementById("artifact-long-copy");
const artifactMood = document.getElementById("artifact-mood");
const artifactMaterial = document.getElementById("artifact-material");
const artifactRarity = document.getElementById("artifact-rarity");

const artifacts = [
  {
    title: "Verdant Gambit",
    subtitle: "A strategy duel pressed into moss, brass, and silence.",
    description:
      "린넨 보드, 눌린 포일 타이포, 그리고 다듬어진 목재 토큰이 먼저 기억에 남는 아티팩트형 전략 게임입니다.",
    series: "Collector Archive",
    seal: "07",
    edition: "Archive 07",
    players: "2-4",
    time: "60 min",
    mood: "Quiet Tension",
    material: "Moss Cloth & Brass",
    rarity: "Collector Cut",
    note: "표지의 질감보다 먼저 여백과 무게가 읽히도록 표면 대비를 낮추고 포일만 남깁니다.",
    optionCopy: "정교한 식물학 테마와 냉정한 전술 플레이가 함께 읽히는 대표 아티팩트.",
    cover: "#355344",
    coverSoft: "#5b7b68",
    glow: "rgba(233, 193, 118, 0.22)",
    warm: "#c98f72",
    mark: "VG",
  },
  {
    title: "Lanterns of Arden",
    subtitle: "A woodland ritual staged under lacquered lantern light.",
    description:
      "짙은 포레스트 그린 표면 위에 따뜻한 조명과 복숭앗빛 목재를 얹어, 부드러운 탐험 감도를 강조한 샘플입니다.",
    series: "Cabinet Selection",
    seal: "12",
    edition: "Cabinet 12",
    players: "1-5",
    time: "75 min",
    mood: "Warm Expedition",
    material: "Lacquer Paper & Rosewood",
    rarity: "Curator Shelf",
    note: "다음 슬라이드의 타이포 위로 오브젝트가 걸쳐지도록 설계해 3차원적인 큐레이션 감을 줍니다.",
    optionCopy: "따뜻한 우드 톤과 숲색 표면이 만나는 가장 서정적인 수집본.",
    cover: "#31483c",
    coverSoft: "#6c845e",
    glow: "rgba(231, 189, 177, 0.18)",
    warm: "#e7bdb1",
    mark: "LA",
  },
  {
    title: "Nocturne Ledger",
    subtitle: "A severe black dossier for players who enjoy deliberate constraint.",
    description:
      "차콜과 브라스를 중심으로 잡아, 문서철 같은 긴장감과 규칙의 정밀함을 전면에 둔 에디션입니다.",
    series: "Midnight Register",
    seal: "03",
    edition: "Register 03",
    players: "2",
    time: "45 min",
    mood: "Severe Precision",
    material: "Charcoal Paper & Foil",
    rarity: "Night Edition",
    note: "불필요한 장식을 모두 덜어내고, 제목과 질감만 남겨 규칙의 밀도를 먼저 전달합니다.",
    optionCopy: "검은 문서철을 펼치듯 시작되는 2인용 집중 전략 수집판.",
    cover: "#1f2627",
    coverSoft: "#465255",
    glow: "rgba(180, 205, 184, 0.14)",
    warm: "#a0a892",
    mark: "NL",
  },
  {
    title: "Brass Orchard",
    subtitle: "An orchard economy dressed in patinated metal and dusk earth.",
    description:
      "금빛과 흙빛을 더 가까이 붙여 가격표, 카테고리 칩, 메타데이터에 온기를 남기는 방향의 샘플입니다.",
    series: "Gallery Reserve",
    seal: "15",
    edition: "Reserve 15",
    players: "3-6",
    time: "90 min",
    mood: "Burnished Harvest",
    material: "Patina Foil & Pressed Board",
    rarity: "Reserve Batch",
    note: "금빛은 정보 전체가 아니라 CTA와 소수의 메타 레이블에만 남겨 컬렉터용 강조점을 만듭니다.",
    optionCopy: "브라스와 웜 우드의 균형이 가장 강하게 드러나는 고밀도 큐레이션 샘플.",
    cover: "#594335",
    coverSoft: "#9f785b",
    glow: "rgba(233, 193, 118, 0.2)",
    warm: "#d6aa78",
    mark: "BO",
  },
];

let currentIndex = 0;

const optionButtons = artifacts.map((artifact, index) => {
  const button = document.createElement("button");
  button.className = "artifact-option";
  button.type = "button";
  button.innerHTML = `
    <div class="artifact-option-top">
      <strong>${artifact.title}</strong>
      <em>${artifact.edition}</em>
    </div>
    <p>${artifact.optionCopy}</p>
  `;
  button.addEventListener("click", () => renderArtifact(index));
  artifactIndex.appendChild(button);
  return button;
});

const animateStage = () => {
  stage.classList.remove("is-swapping");
  window.requestAnimationFrame(() => {
    stage.classList.add("is-swapping");
  });
};

const renderArtifact = (index) => {
  const artifact = artifacts[index];
  currentIndex = index;

  heroTitle.textContent = artifact.title;
  heroSubtitle.textContent = artifact.subtitle;
  heroSeries.textContent = artifact.series;
  heroSeal.textContent = artifact.seal;
  heroDescription.textContent = artifact.description;
  heroEdition.textContent = artifact.edition;
  heroPlayers.textContent = artifact.players;
  heroTime.textContent = artifact.time;
  heroNote.textContent = artifact.note;
  artifactLongCopy.textContent = artifact.description;
  artifactMood.textContent = artifact.mood;
  artifactMaterial.textContent = artifact.material;
  artifactRarity.textContent = artifact.rarity;

  stage.style.setProperty("--artifact-cover", artifact.cover);
  stage.style.setProperty("--artifact-cover-soft", artifact.coverSoft);
  stage.style.setProperty("--artifact-glow", artifact.glow);
  stage.style.setProperty("--artifact-warm", artifact.warm);
  stage.style.setProperty("--artifact-mark", `"${artifact.mark}"`);

  optionButtons.forEach((button, buttonIndex) => {
    button.classList.toggle("is-active", buttonIndex === index);
  });

  animateStage();
};

prevButton.addEventListener("click", () => {
  const nextIndex = (currentIndex - 1 + artifacts.length) % artifacts.length;
  renderArtifact(nextIndex);
});

nextButton.addEventListener("click", () => {
  const nextIndex = (currentIndex + 1) % artifacts.length;
  renderArtifact(nextIndex);
});

cycleButton.addEventListener("click", () => {
  const nextIndex = (currentIndex + 1) % artifacts.length;
  renderArtifact(nextIndex);
});

window.addEventListener("keydown", (event) => {
  if (event.key === "ArrowRight") {
    renderArtifact((currentIndex + 1) % artifacts.length);
  }

  if (event.key === "ArrowLeft") {
    renderArtifact((currentIndex - 1 + artifacts.length) % artifacts.length);
  }
});

renderArtifact(0);
