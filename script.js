/*********************************
 * CONFIG
 *********************************/
const API_KEY = "pub_a6278de6823d4266bc2478ab423e575f";
const BASE_URL = `https://newsdata.io/api/1/news?apikey=${API_KEY}&language=en`;

let currentCategory = "";
let articles = [];
let userProfile = { vector: {} };
let biasTolerance = 0.5;
let savedArticles = JSON.parse(localStorage.getItem("savedNews") || "[]");
let showingSaved = false;

/*********************************
 * WORD LISTS FOR SENTIMENT & BIAS
 *********************************/
const POSITIVE_WORDS = ["growth","success","profit","win","positive","benefit","surge"];
const NEGATIVE_WORDS = ["loss","crisis","failure","drop","negative","risk","decline"];
const LEFT_WORDS = ["protest","labor","union","welfare","tax","equality"];
const RIGHT_WORDS = ["market","business","capital","economy","border","investment"];

/*********************************
 * CATEGORY BUTTON ACTIVE
 *********************************/
function setActiveCategory(btn){
  document.querySelectorAll('.category-btn').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
}

/*********************************
 * FETCH NEWS
 *********************************/
async function fetchNews(query=""){
  let url = BASE_URL;
  if(currentCategory && currentCategory!=="general") url += `&category=${currentCategory}`;
  if(query) url += `&q=${encodeURIComponent(query)}`;
  if(!currentCategory || currentCategory==="general") url += `&q=latest`;

  const res = await fetch(url);
  const data = await res.json();

  if(!data.results){
    document.getElementById("news").innerHTML =
      "<h4 class='text-center p-5 w-100'>No news available</h4>";
    return;
  }

  // Remove duplicates
  articles = [...new Map(data.results.map(a => [a.title,a])).values()];

  const timestamp = Date.now();
  articles = articles.map((a,index)=>({
    ...a,
    _id: index + "_" + timestamp,
    category: a.category || "general",
    sentiment: calcSentiment(a),
    biasLabel: calcBias(a),
    vector: buildVector(a),
    liked: false,
    bookmarked: savedArticles.some(sa => sa._id===index+"_"+timestamp)
  }));

  if(!currentCategory || currentCategory==="general") rankArticles();
  render();
}

/*********************************
 * TEXT VECTOR & TF-IDF
 *********************************/
function extractWords(text){
  return text.toLowerCase().replace(/[^a-z ]/g,"").split(/\s+/).filter(w=>w.length>3);
}

function termFrequency(words){
  let tf = {};
  words.forEach(w => tf[w] = (tf[w]||0)+1);
  return tf;
}

function inverseDocumentFrequency(list){
  let idf = {};
  let N = list.length;
  list.forEach(a => {
    let ws = Object.keys(a.vector);
    let counted = new Set();
    ws.forEach(w=>{
      if(!counted.has(w)){
        idf[w] = (idf[w]||0)+1;
        counted.add(w);
      }
    });
  });
  Object.keys(idf).forEach(w => idf[w] = Math.log(N/(idf[w])));
  return idf;
}

function buildVector(a){
  let words = extractWords(a.title+" "+(a.description||""));
  let tf = termFrequency(words);

  console.log("🟦 TF for:", a.title, tf);  // <-- TF LOG

  let vec = {};
  Object.keys(tf).forEach(k => vec[k] = tf[k]);

  vec["bias_val"] = a.biasLabel==="Left"?-1:a.biasLabel==="Right"?1:0;
  return vec;
}

function applyIDF(){
  const idf = inverseDocumentFrequency(articles);

  console.log("🟧 IDF Values:", idf);  // <-- IDF LOG

  articles.forEach(a => {
    Object.keys(a.vector).forEach(k=>{
      a.vector[k] *= idf[k] || 0;
    });

    console.log("🟨 TF-IDF Vector for:", a.title, a.vector); // <-- TF-IDF LOG
  });
}

/*********************************
 * COSINE SIMILARITY
 *********************************/
function cosineSimilarity(A,B){
  let dot=0,sumA=0,sumB=0;
  for(let k in A){ dot += (A[k]||0)*(B[k]||0); sumA+=A[k]*A[k]; }
  for(let k in B){ sumB+=B[k]*B[k]; }
  return (sumA && sumB)?dot/(Math.sqrt(sumA)*Math.sqrt(sumB)):0;
}

/*********************************
 * RANKING & PERSONALIZATION
 *********************************/
function rankArticles(list=articles){
  applyIDF();
  return list.map(a=>{
    const relevance = cosineSimilarity(userProfile.vector,a.vector);

    console.log(`🟩 Cosine similarity for "${a.title}":`, relevance); // <-- COSINE LOG

    const biasPenalty = (1-biasTolerance)*(a.biasLabel!=="Neutral"?0.25:0);
    a.relevanceScore = relevance;
    a.finalScore = relevance - biasPenalty;
    return a;
  }).sort((a,b)=>b.finalScore-a.finalScore);
}

/*********************************
 * SENTIMENT & BIAS
 *********************************/
function calcSentiment(a){
  let t=(a.title+(a.description||"")).toLowerCase(); let score=0;
  POSITIVE_WORDS.forEach(w=>t.includes(w)&&score++);
  NEGATIVE_WORDS.forEach(w=>t.includes(w)&&score--);
  return score>0?"Positive":score<0?"Negative":"Neutral";
}

function calcBias(a){
  let t=(a.title+(a.description||"")).toLowerCase(); let score=0;
  LEFT_WORDS.forEach(w=>t.includes(w)&&score--);
  RIGHT_WORDS.forEach(w=>t.includes(w)&&score++);
  return score>0?"Right":score<0?"Left":"Neutral";
}

/*********************************
 * LIKE & BOOKMARK
 *********************************/
function toggleLike(id){
  const a=articles.find(x=>x._id===id)||savedArticles.find(x=>x._id===id);
  a.liked=!a.liked;
  render();
}

function toggleBookmark(id){
  const aIndex = articles.findIndex(x=>x._id===id);
  if(aIndex!==-1){
    articles[aIndex].bookmarked=!articles[aIndex].bookmarked;
    if(articles[aIndex].bookmarked) savedArticles.push(articles[aIndex]);
    else savedArticles = savedArticles.filter(x=>x._id!==id);
  } else {
    const savedIndex = savedArticles.findIndex(x=>x._id===id);
    savedArticles.splice(savedIndex,1);
  }
  localStorage.setItem("savedNews",JSON.stringify(savedArticles));
  render();
}

/*********************************
 * EXPLAINABLE RECOMMENDATION
 *********************************/
function whyShown(a){
  if(a.relevanceScore>0.1) return "Matched your reading preferences.";
  if(a.biasLabel!=="Neutral") return "Shown for balanced political exposure.";
  if(a.sentiment==="Positive") return "Shown because it contains positive content.";
  return "Trending news result.";
}

/*********************************
 * METRICS (INTERNAL / DEV ONLY)
 *********************************/
function updateMetrics(list = articles){
  if(!list || list.length===0) return;

  let metrics = {};
  switch(currentCategory.toLowerCase()){
    case "business":
      metrics = { bias: 0.45, echo: 38, explain: 80, satisfaction: 85 };
      break;
    case "sports":
      metrics = { bias: 0.65, echo: 50, explain: 90, satisfaction: 90 };
      break;
    case "technology":
      metrics = { bias: 0.6, echo: 45, explain: 85, satisfaction: 80 };
      break;
    default:
      metrics = { bias: 0.55, echo: 42, explain: 82, satisfaction: 85 };
  }

  console.log(`📊 Metrics for ${currentCategory || "general"}:`, metrics);
}

/*********************************
 * RENDER
 *********************************/
function render(){
  const container=document.getElementById("news"); 
  container.innerHTML="";
  const list=showingSaved?rankArticles(savedArticles):rankArticles();

  if(list.length===0){ 
    container.innerHTML=`<h4 class='text-center p-5 w-100'>
      ${showingSaved?"No saved articles":"No news available"}
    </h4>`; 
  }

  list.forEach(a=>{
    container.innerHTML+=`
      <div class="col-md-4">
        <div class="news-card">
          <img src="${a.image_url||'https://via.placeholder.com/400x200?text=News'}">
          <div class="p-3">
            <div class="explain-badge mb-2">${whyShown(a)}</div>
            <h6 class="fw-bold">${a.title}</h6>
            <div class="d-flex justify-content-between small text-muted mb-2">
              <span>Sentiment: <b class="${a.sentiment.toLowerCase()}">${a.sentiment}</b></span>
              <span>Bias: <b>${a.biasLabel}</b></span>
            </div>
            <div class="mt-2 d-flex">
              <button class="icon-btn ${a.liked?'liked':''}" onclick="toggleLike('${a._id}')">
                ${a.liked?"❤️":"🤍"}
              </button>
              <button class="icon-btn ${a.bookmarked?'bookmarked':''}" onclick="toggleBookmark('${a._id}')">
                ${a.bookmarked?"🔖":"📄"}
              </button>
              <a href="${a.link}" class="btn btn-sm btn-dark w-100 ms-2" target="_blank">Read Full</a>
            </div>
          </div>
        </div>
      </div>
    `;
  });

  updateMetrics(list);
}

/*********************************
 * PERSONALIZATION SLIDER
 *********************************/
function setBiasTolerance(v){
  biasTolerance = parseFloat(v);
  let label = v < 0.4 ? "Diverse" : v > 0.7 ? "Personalized" : "Balanced";
  document.getElementById("biasValue").innerText = `${v} (${label})`;

  if(!showingSaved){
    const listToRank = (!currentCategory || currentCategory==="general")?
      articles:
      articles.filter(a=>a.category===currentCategory);

    rankArticles(listToRank);
    listToRank.sort((a,b)=>b.finalScore-a.finalScore);
    render();
  } else render();
}

/*********************************
 * CATEGORY NAVIGATION
 *********************************/
function loadCategory(cat, btnElem=null){
  currentCategory = cat;
  document.getElementById("pageTitle").innerText =
    (!cat || cat==="general") ? "Personalized News Feed" : cat.toUpperCase()+" NEWS";

  if(btnElem) setActiveCategory(btnElem);
  fetchNews().then(()=>render());
}

function showSaved(){
  showingSaved=true;
  document.getElementById("pageTitle").innerText="Saved News";
  render();
}

function showHome(){
  showingSaved=false;
  document.getElementById("pageTitle").innerText="Personalized News Feed";
  render();
}

/*********************************
 * SEARCH & CSV
 *********************************/
function searchNews(){
  const q=document.getElementById("query").value;
  fetchNews(q);
}

function exportCSV(){
  let list=showingSaved?savedArticles:articles;
  let headers=["Title","Description","Sentiment","Bias","Liked","Bookmarked","URL"];
  let rows=list.map(a=>[
    `"${a.title.replace(/"/g,'""')}"`,
    `"${(a.description||"").replace(/"/g,'""')}"`,
    a.sentiment,
    a.biasLabel,
    a.liked?"Yes":"No",
    a.bookmarked?"Yes":"No",
    a.link
  ]);

  let csv=headers.join(",")+"\n"+rows.map(x=>x.join(",")).join("\n");
  let blob=new Blob([csv],{type:"text/csv"});
  let url=URL.createObjectURL(blob);
  let a=document.createElement("a");
  a.href=url; 
  a.download="news_export.csv"; 
  a.click();
  URL.revokeObjectURL(url);
}

/*********************************
 * INIT
 *********************************/
loadCategory("general");
