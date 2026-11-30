"use strict";
// Text for the demo data: talk titles, chat messages, forum threads. Mostly English with some Chinese and Malay,
// the way an international community actually writes.

const TALKS = [
  "Label-Efficient Segmentation for Low-Resource Clinics",
  "Self-Supervised Pretraining Is Not Enough for Distribution Shift",
  "Neural Radiance Fields for Cultural Heritage Sites",
  "Gaussian Splatting at City Scale on a Single GPU",
  "Uncertainty-Aware Polyp Segmentation with Test-Time Adaptation",
  "Federated Segmentation Across Four Hospitals Without Sharing a Single Scan",
  "When Do Vision-Language Models Hallucinate? A Controlled Study",
  "Physics-Based Cloth Simulation for Real-Time Avatars",
  "Temporal Graph Retrieval at Scale",
  "Benchmarking Robustness of Medical Foundation Models Across 23 Countries",
  "Learning to Relight Portraits from a Single Phone Capture",
  "Sparse-View 3D Reconstruction with Diffusion Priors",
  "Efficient Fine-Tuning for Ultrasound on Edge Devices",
  "Fairness Audits for Dermatology Classifiers on Darker Skin Tones",
  "Embodied Agents that Ask for Help",
  "Speech Recognition for Yorùbá and Hausa with 10 Hours of Data",
  "Differentially Private Training Without the Accuracy Cliff",
  "Interactive Visualization for Explaining Model Failures to Clinicians",
  "Real-Time Hair Rendering with Neural Textures",
  "Graph Neural Networks for Traffic Forecasting in Southeast Asian Cities",
  "Evaluating LLM Agents on Long-Horizon Scientific Tasks",
  "Accessible Data Visualization for Screen-Reader Users",
  "Point Cloud Completion for Autonomous Driving in Heavy Rain",
  "Bayesian Deep Learning Under Label Noise",
  "Synthesizing Training Data for Rare Diseases",
  "Motion Capture from Monocular Video in the Wild",
  "A Survey of Benchmarks We Should Retire",
  "Learning Material Appearance from Smartphone Flash Photos",
  "Few-Shot Anomaly Detection in Industrial Inspection",
  "Explaining Retrieval-Augmented Generation to End Users",
  "Robust Visual Place Recognition Across Seasons",
  "Privacy-Preserving Gait Analysis for Elderly Care",
  "Scaling Laws for Multimodal Medical Models",
  "Procedural Generation of Tropical Vegetation",
  "Teaching Computer Vision with Low-Cost Hardware in Rural Schools",
  "Video Diffusion with Consistent 3D Geometry",
  "Calibrated Confidence for Clinical Decision Support",
  "Self-Supervised Depth Estimation for Underwater Robots",
  "Data-Efficient Satellite Imagery Segmentation for Flood Mapping",
  "Weakly Supervised Lesion Localization from Radiology Reports",
];
const KEYNOTES = [
  ["Towards Robust Multimodal Perception in the Wild", "Daniel Okafor (Northbridge University)"],
  ["Forty Years of Pattern Recognition: What Lasted, What Didn't", "Hans-Joachim von Würtemberg-Hohenstein (Rheinland Technical University)"],
  ["Graphs Everywhere: Retrieval, Reasoning and the Web of Science", "Aiko Tanaka (Kansai Graduate Institute)"],
  ["Rendering the Real World for Everyone", "Chen Mei-Ling (Formosa Institute of Technology)"],
];
const SESSIONS = ["Medical Imaging I", "Neural Rendering", "Vision & Language", "3D Reconstruction", "Robustness & Fairness",
  "Medical Imaging II", "Graphs & Retrieval", "Efficient Learning", "Human-Centred AI", "Animation & Simulation", "Robotics & Embodied AI", "Privacy & Security"];
const EXTRA_SPEAKERS = ["Hannah Whitfield", "Raúl Domínguez", "Ayesha Siddiqui", "Tomás Novák", "Fatima Zahra Benali", "Kenji Morimoto",
  "Isabela Costa", "Wei Zhang", "Laila Haddad", "Oskar Lindgren", "Zanele Dube", "Arnav Mehta", "Yuki Nakamura", "Sarah Goldberg",
  "Mohammed Al-Farsi", "Ewa Kowalczyk", "Diego Alvarez", "Nadia Rahman", "Pierre Lambert", "Ngozi Okeke"];
const ABSTRACT = (t) => `We present ${t.charAt(0).toLowerCase() + t.slice(1)}. Our method is simple to implement, runs on modest hardware, and we release code, ` +
  "models and a cleaned benchmark. Experiments on three public datasets and one new real-world collection show consistent gains over strong baselines, " +
  "and we discuss where it still fails.";

// Conference chat ('conf:<id>'): [who, text, minutes ago]
const LIVE_CHAT = [
  ["priya", "Landed at KLIA 🙌 Anyone know if the KLIA Ekspres connects easily to the venue?", 600],
  ["haziq", "Yes! KLIA Ekspres to KL Sentral, then LRT Kelana Jaya line to KLCC station. About 50 minutes total.", 590],
  ["mateo", "Badge pickup is already open on Level 2, took me 3 minutes.", 300],
  ["minjun", "Is the welcome reception tonight or tomorrow?", 240],
  ["khadijah", "Tomorrow at 18:30 in the Plenary foyer, according to the programme.", 235],
  ["lukas", "Poster boards are 90 × 120 cm portrait btw, not landscape. Learned this the hard way 😅", 180],
  ["dewi", "Thanks Lukas! Reprinting now… anyone know a print shop near KLCC open late?", 170],
  ["aina", "There's a print shop in Suria KLCC lower ground, open till 10 pm. Tell them it's for the conference, they're used to it.", 160],
  ["xiaoyu", "Great tip. 明天的主旨报告大家一起去？I'll be in the third row.", 90],
  ["chiamaka", "Anyone up for dinner at Jalan Alor tonight? Meeting at the hotel lobby 19:30.", 45],
  ["james", "Count me in!", 40],
  ["aina", "Join us! I'll bring two of my students. Try the char kuey teow at the far end 😋", 30],
];
const SOON_CHAT = [
  ["james", "Sydney local here. If you need anything (SIM cards, coffee, beaches), ask away.", 1500],
  ["minh", "Is it easy to get from the airport to Darling Harbour by train?", 1400],
  ["james", "Airport Link to Central or Town Hall, then a 10-minute walk. Opal or tap your card.", 1380],
  ["priya", "Anyone doing the workshop on federated learning on Saturday?", 600],
  ["ananya", "Yes, giving a short talk there! Come say hi.", 590],
];
const UP_CHAT = [
  ["olivia", "Welcome to Montréal in February! Bring real boots, the sidewalks get icy.", 4000],
  ["aina", "Good advice, coming from 32°C Kuala Lumpur 🥶", 3990],
  ["oluwaseun", "Has anyone's visitor visa come through yet? Applied 9 weeks ago.", 2000],
  ["youssef", "Mine took 11 weeks last year. Apply early, everyone!", 1990],
];

// Direct messages with Aina: [other, [[fromMain?, text, minutes ago]...], unread count for Aina]
const DMS = [
  ["okafor", [
    [0, "Aina, I'm giving the opening keynote in KL. Would you look over my slides on robustness? You'll recognise two of the figures 😊", 2900],
    [1, "Of course! Send them over. And congratulations, the programme looks fantastic.", 2880],
    [0, "Attached on the Discuss page of last year's ECCV talk, same deck mostly. Slide 14 is new.", 2870],
    [1, "Slide 14 is lovely. Maybe add the per-country breakdown from our TMI paper? Reviewers always ask.", 1500],
    [0, "Good idea. Coffee on Tuesday? I'd like to hear how Haziq's thesis is going.", 200],
    [0, "Also: Chiamaka asked whether she could visit your lab for 3 months next year. I'm all for it.", 180],
  ], 2],
  ["xiaoyu", [
    [0, "Aina 你好！我们的联合基金申请材料准备得怎么样了？", 5000],
    [1, "Almost done! I'll send the budget section by Friday. 谢谢晓雨老师！", 4900],
    [0, "No rush. We could finalise it in KL in person.", 4800],
    [1, "Perfect. Lunch after the first keynote?", 1300],
    [0, "好的，就这么定了 👍", 1290],
  ], 0],
  ["mateo", [
    [0, "Hola Aina! Are you giving a talk this time or just enjoying the city?", 3000],
    [1, "Haziq has a poster and I'm on a panel. You?", 2990],
    [0, "Neural Rendering session on day 2. I sent you a meeting request for a coffee, hope that's OK.", 60],
  ], 1],
  ["haziq", [
    [1, "Haziq, have you printed the poster? Remember the 90 × 120 portrait size.", 400],
    [0, "Dah siap, Dr! Printed at Suria KLCC. Collecting it at 8 pm.", 380],
    [1, "Bagus. Practise the 2-minute pitch with Wei Ling tonight.", 370],
    [0, "Will do. Thank you Dr. Aina 🙏", 365],
  ], 0],
  ["priya", [
    [0, "Hey! Are you joining the federated learning workshop in Sydney after KL?", 900],
    [0, "We need one more speaker for the panel. You'd be perfect 🙂", 880],
  ], 2],
  ["lukas", [
    [0, "Hi Dr. Aina, Daniel said I should ask you about the polyp dataset licence. Could we use it for a benchmark?", 120],
  ], 1],
  ["junhao", [
    [0, "Dr. Aina! It's Jun Hao, your MSc student from 2017. I just joined and asked to be added to your lineage 😄", 1000],
    [1, "Jun Hao! So good to see you here. I'll confirm it tonight.", 980],
  ], 0],
];

const GROUP_CHAT = {
  kl: [
    ["aina", "Hi all, I made this group for the KL → Montréal trip. I booked QR 849 via Doha on the 14th.", 9000],
    ["haziq", "Same flight booked ✅", 8800],
    ["weiling", "Mine is Emirates via Dubai, arriving 2 hours later. I'll wait for you at the airport!", 8600],
    ["junhao", "Flying from Singapore, will meet you all at YUL.", 8000],
    ["aina", "I'll book an Uber XL from the airport. Remember thermal wear, it's −15°C 🥶", 3000],
    ["weiling", "Mana nak beli winter jacket murah di KL? 😂", 2900],
    ["haziq", "Uniqlo at Pavilion has heattech!", 2890],
  ],
  eu: [
    ["lukas", "Europe crew: flights from LHR on Sunday look cheapest, ~£520 return.", 7000],
    ["chiamaka", "Booked! Arriving Sunday 3pm.", 6900],
    ["claire", "I'll come from Lyon via Paris, arriving Sunday evening. Dinner Monday?", 6500],
    ["rafael", "Sim! Count me in.", 6400],
  ],
  live: [
    ["haziq", "Poster hall crew: let's meet at the Exhibition Hall B entrance at 9:45 on Tuesday to set up together.", 500],
    ["khadijah", "OK! I'll bring the tape and pins.", 480],
    ["arjun", "I can take photos of everyone's poster for the lab website 📸", 470],
    ["dewi", "Thank you for letting me join, I'm presenting next to you!", 300],
  ],
  syd: [
    ["james", "I'll pick up anyone landing Dec 7 morning, my car fits 4.", 2000],
    ["priya", "Landing 7:40 am from Singapore 🙏", 1900],
    ["minjun", "8:15 from Seoul!", 1850],
    ["minh", "I'm on the same flight as Priya.", 1800],
  ],
  sfo: [
    ["sofia", "Looking at a 4-bedroom place in the Mission, about $95/night each. Anyone?", 4000],
    ["ananya", "Yes please! I'm there Apr 25–29.", 3900],
  ],
  past: [
    ["ingrid", "Ferry to Copenhagen leaves at 10:20 from the station. Meet at platform 2!", 120000],
    ["aina", "On my way, running 5 min late 🏃‍♀️", 119990],
    ["mateo", "Best day trip ever. Photos are up in the conference album.", 115000],
  ],
};

// Forum threads. kind 'talk' threads point at a programme talk (title match) or carry their own speaker.
const FORUM = {
  past: [
    { kind: "talk", title: TALKS[0], by: "haziq", speaker: "aina", ok: 1, file: ["slides-medical", "Slides (PDF)"], session: "Medical Imaging I",
      body: "Discussion for Dr. Aina's oral. Slides are attached; questions welcome here.", votes: 14,
      posts: [
        ["lukas", "Great talk. How sensitive is the pseudo-label threshold? You showed 0.9, did you try anything adaptive?", [
          ["aina", "Thanks Lukas! We tried an adaptive threshold per class (Appendix C). It helps for rare classes but adds a hyper-parameter. Happy to share the code.", true]]],
        ["minjun", "Would this work for 3D CT volumes or is it 2D only?", [
          ["aina", "We have a 3D version in progress, @Kim Min-jun. Memory is the bottleneck, but patch-based training works.", true, ["minjun"]]]],
        ["grace", "This is exactly what our clinics in Nairobi need. Could we talk about a pilot?", [
          ["aina", "Absolutely, Grace! I'll message you.", true]]],
      ] },
    { kind: "talk", title: TALKS[1], by: "chiamaka", speaker: "okafor", ok: 1, file: ["slides-multimodal", "Keynote slides"], session: "Robustness & Fairness",
      body: "Prof. Okafor's talk on distribution shift. Post your questions and he will answer here.", votes: 22,
      posts: [
        ["claire", "The 23-country benchmark is fantastic. Is it public?", [["okafor", "Releasing in January with @Nurul Aina binti Ahmad Faizal, who collected the ASEAN portion.", true, ["aina"]]]],
        ["aina", "For the record: the Malaysian and Indonesian sites were the hardest to label. Thanks to Dewi's team for the help!", []],
        ["emre", "Did you look at adversarial shifts too, or only natural ones?", [["okafor", "Natural only. Adversarial is a different beast, and your group knows it better!", true]]],
      ] },
    { kind: "talk", title: TALKS[2], by: "rafael", speaker: "mateo", ok: 1, session: "Neural Rendering",
      body: "Mateo's talk on scanning cultural heritage sites. The Machu Picchu results were stunning.", votes: 9,
      posts: [
        ["aina", "How many photos did you need per site? Our museum partners can only give us ~200.", [["mateo", "200 is enough for a small site with our priors. Let's talk in KL!", true]]],
        ["meiling", "Beautiful results. Would love to try this on temples in Taiwan.", []],
      ] },
    { kind: "general", title: "Slides & posters from this year: share yours here", by: "ingrid", votes: 31,
      body: "Post a link or attach your slides/poster so people who missed your session can catch up. Please only share what you're allowed to share.",
      posts: [
        ["haziq", "Our poster on semi-supervised polyp segmentation is attached on the talk thread above. Code: github.com (link in the paper).", []],
        ["sebastian", "Slides for the photogrammetry workshop coming soon.", []],
        ["james", "Thanks for organising this, Ingrid!", []],
      ] },
    { kind: "general", title: "Reproducibility: has anyone got the official evaluation code running?", by: "minh", votes: 6,
      body: "I keep getting a CUDA mismatch with the released Docker image. Any tips?",
      posts: [["lukas", "Use the 12.1 tag, not latest. Took me a day to figure out.", [["minh", "That worked, thank you!!", false]]]] },
  ],
  past2: [
    { kind: "talk", title: TALKS[4], by: "chiamaka", speaker: "aina", ok: 0, session: "Medical Imaging II",
      body: "Opening a thread for this talk. Dr. Aina, could you confirm you're the speaker so you can upload slides?", votes: 4,
      posts: [["weiling", "The test-time adaptation part was very clear. Is there a video recording?", []]] },
    { kind: "talk", title: TALKS[5], by: "weiling", speaker: "weiling", ok: 1, session: "Medical Imaging II",
      body: "My first oral! Questions welcome 😊", votes: 17,
      posts: [
        ["qihang", "How did you handle the non-IID label distributions across the four hospitals?", [["weiling", "We used a per-site batch-norm and FedProx. Details in Section 4.2!", true]]],
        ["aina", "So proud of you, Wei Ling 👏", []],
      ] },
  ],
  live: [
    { kind: "general", title: "Best coffee near the venue between sessions?", by: "priya", votes: 12,
      body: "We have 30-minute breaks. Where can we get good coffee within 5 minutes' walk?",
      posts: [
        ["haziq", "VCR is a bit far. Inside the mall there's a decent specialty place on Level 2.", []],
        ["aina", "Try a teh tarik at the mamak across the street. Not coffee, but you'll thank me ☕", [["priya", "Sold.", false], ["james", "Can confirm, life changing.", false]]],
      ] },
    { kind: "general", title: "Prayer rooms and halal food near the venue", by: "haziq", votes: 8,
      body: "Surau on Level 3, near Hall 405. Most food courts nearby are halal. Ask me if you need anything!",
      posts: [["youssef", "Very helpful, thank you!", []]] },
    { kind: "general", title: "Neural Rendering session speakers: let's sync slides", by: "mateo", votes: 3,
      body: "To avoid repeating background slides, let's agree on who explains the basics. I can do a 2-minute intro.",
      posts: [["rafael", "Perfect, I'll skip my background slides then.", []], ["meiling", "Agreed!", []]] },
    { kind: "keynote", by: "lukas", votes: 7, body: "Pre-questions for the opening keynote. The speaker said he'd look at them before the talk.",
      posts: [["lukas", "Do you think current robustness benchmarks are themselves too narrow?", []], ["ananya", "Any lessons for language models?", []]] },
  ],
  up: [
    { kind: "general", title: "Visa for Canada: how long did your visitor visa take?", by: "aina", votes: 19,
      body: "Malaysians just need an eTA, but I know many colleagues need a full visitor visa. Share your timelines so others can plan.",
      posts: [
        ["oluwaseun", "Nigeria: applied 9 weeks ago, biometrics done, still waiting. Applying right after acceptance is a must.", [
          ["aina", "Fingers crossed, Oluwaseun! The organisers' invitation letter helped my students last time.", true]]],
        ["minh", "Vietnam: 6 weeks.", []],
        ["youssef", "Egypt: 11 weeks last year. Tip: include the registration receipt.", []],
      ] },
    { kind: "general", title: "Student volunteers: applications open", by: "olivia", votes: 11,
      body: "Free registration in exchange for 2 shifts. Deadline is in 3 weeks. Happy to answer questions as a local organiser." , posts: [] },
  ],
  soon: [
    { kind: "general", title: "Shared ride from the airport on Dec 7?", by: "james", votes: 5,
      body: "I have space for 4 in my car on the morning of Dec 7.", posts: [["priya", "Yes please! 7:40 arrival.", []]] },
  ],
};

module.exports = { TALKS, KEYNOTES, SESSIONS, EXTRA_SPEAKERS, ABSTRACT, LIVE_CHAT, SOON_CHAT, UP_CHAT, DMS, GROUP_CHAT, FORUM };
