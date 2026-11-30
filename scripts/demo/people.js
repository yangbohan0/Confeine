"use strict";
// Fictional scholars and institutions for the demo data (scripts/demo_data.js). Any resemblance to real
// people is accidental. `adv` is the key of their doctoral/master's advisor; cohort is the year they started.
const P = (key, name, title, inst, country, city, field, sub, m, topics, extra = {}) =>
  Object.assign({ key, name, title, inst, country, city, field, sub, cit: m[0], h: m[1], i10: m[2], works: m[3], topics }, extra);

const PEOPLE = [
  P("aina", "Nurul Aina binti Ahmad Faizal", "Senior Lecturer", "Universiti Teknologi Seri Kembangan", "MY", "Kuala Lumpur", "cs", "AI", [3840, 24, 41, 68],
    ["Medical Image Analysis", "Computer Vision", "Self-Supervised Learning"],
    { gender: "woman", adv: "okafor", cohort: 2010, degree: "phd", homepage: "", twitter: "",
      bio: "I lead the Clinical Vision Lab. We build label-efficient methods for medical imaging that work in under-resourced hospitals. Always happy to chat about collaborations across ASEAN.\n我们实验室欢迎来自世界各地的访问学生。" }),
  P("okafor", "Daniel Okafor", "Professor of Computer Vision", "Northbridge University", "GB", "London", "cs", "AI", [21400, 52, 120, 140],
    ["Computer Vision", "Representation Learning", "Self-Supervised Learning"],
    { gender: "man", adv: "hans", cohort: 1999, degree: "phd", bio: "Head of the Visual Learning Group. Robust perception, representation learning, and evaluation that reflects the real world." }),
  P("hans", "Hans-Joachim von Würtemberg-Hohenstein", "Professor Emeritus", "Rheinland Technical University", "DE", "Aachen", "cs", "AI", [61200, 88, 310, 420],
    ["Pattern Recognition", "Computer Vision", "Statistical Learning"],
    { gender: "man", bio: "Forty years of pattern recognition. Now mostly mentoring, hiking the Eifel and reviewing far too many papers." }),
  P("tanaka", "Aiko Tanaka", "Professor", "Kansai Graduate Institute", "JP", "Kyoto", "cs", "DB", [15800, 47, 102, 175],
    ["Graph Neural Networks", "Data Mining", "Information Retrieval"], { gender: "woman", adv: "hans", cohort: 1995, degree: "phd" }),
  P("claire", "Claire Dubois-Lefèvre", "Research Director", "École Polytechnique du Rhône", "FR", "Lyon", "cs", "AI", [18800, 49, 110, 160],
    ["Learning Theory", "Optimization", "Generalization"], { gender: "woman", adv: "hans", cohort: 1997, degree: "phd" }),
  P("mateo", "Mateo Fernández-Castillo", "Associate Professor", "Universidad del Pacífico Sur", "CL", "Santiago", "cs", "CG", [7400, 33, 70, 92],
    ["Neural Rendering", "3D Reconstruction", "Computer Graphics"], { gender: "man", adv: "okafor", cohort: 2004, degree: "phd",
      bio: "3D vision and neural rendering. Currently obsessed with digitising cultural heritage sites in the Andes." }),
  P("lukas", "Lukas Brenner", "PhD Student", "Northbridge University", "GB", "London", "cs", "AI", [890, 11, 12, 19],
    ["Vision-Language Models", "Multimodal Learning", "Computer Vision"], { gender: "man", adv: "okafor", cohort: 2023, degree: "phd" }),
  P("chiamaka", "Chiamaka Eze", "PhD Student", "Northbridge University", "GB", "London", "cs", "AI", [420, 7, 5, 12],
    ["Vision-Language Models", "Fairness", "Medical Image Analysis"], { gender: "woman", adv: "okafor", cohort: 2023, degree: "phd" }),
  P("youssef", "Youssef El-Amrani", "Assistant Professor", "Nile Delta University", "EG", "Cairo", "cs", "AI", [2600, 21, 30, 41],
    ["Domain Adaptation", "Remote Sensing", "Computer Vision"], { gender: "man", adv: "okafor", cohort: 2012, degree: "phd" }),
  P("haziq", "Muhammad Haziq bin Rosli", "PhD Candidate", "Universiti Teknologi Seri Kembangan", "MY", "Kuala Lumpur", "cs", "AI", [310, 6, 4, 11],
    ["Medical Image Segmentation", "Semi-Supervised Learning", "Computer Vision"], { gender: "man", adv: "aina", cohort: 2022, degree: "phd" }),
  P("weiling", "Tan Wei Ling", "PhD Student", "Universiti Teknologi Seri Kembangan", "MY", "Kuala Lumpur", "cs", "AI", [95, 4, 1, 6],
    ["Federated Learning", "Medical Image Analysis", "Privacy-Preserving Machine Learning"], { gender: "woman", adv: "aina", cohort: 2024, degree: "phd" }),
  P("khadijah", "Siti Khadijah binti Omar", "PhD Student", "Universiti Teknologi Seri Kembangan", "MY", "Kuala Lumpur", "cs", "AI", [60, 3, 0, 4],
    ["Medical Image Analysis", "Uncertainty Estimation", "Computer Vision"], { gender: "woman", adv: "aina", cohort: 2024, degree: "phd" }),
  P("arjun", "Arjun Venkataraman", "Master's Student", "Universiti Teknologi Seri Kembangan", "MY", "Kuala Lumpur", "cs", "AI", [12, 1, 0, 2],
    ["Medical Image Segmentation", "Efficient Deep Learning"], { gender: "man", cohort: 2024, degree: "master" }),
  P("junhao", "Lim Jun Hao", "Research Engineer", "Marina Bay Institute for AI", "SG", "Singapore", "cs", "AI", [140, 5, 2, 8],
    ["Medical Image Analysis", "MLOps", "Computer Vision"], { gender: "man", cohort: 2017, degree: "master" }),
  P("xiaoyu", "林晓雨", "教授", "东湖大学 Eastlake University", "CN", "Wuhan", "cs", "AI", [48210, 71, 190, 260],
    ["Computer Vision", "Multimodal Learning", "Medical Image Analysis"], { gender: "woman",
      bio: "研究方向：多模态学习、医学影像。Multimodal learning and medical imaging; we release all our code and data." }),
  P("qihang", "陈启航", "博士后", "南岭科技大学 Southridge University of Science and Technology", "CN", "Shenzhen", "cs", "SC", [3120, 22, 30, 45],
    ["Federated Learning", "Privacy-Preserving Machine Learning", "Network Security"], { gender: "man", adv: "xiaoyu", cohort: 2012, degree: "phd" }),
  P("yizhou", "王一舟", "副教授", "西岭师范大学 Xiling Normal University", "CN", "Xi'an", "cs", "SE", [5200, 29, 61, 97],
    ["Software Testing", "Program Analysis", "Large Language Models"], { gender: "man" }),
  P("sofia", "Sofia Marín", "Assistant Professor", "Lakeside Institute of Technology", "US", "Seattle", "cs", "HI", [6900, 31, 58, 88],
    ["Human-Computer Interaction", "Accessibility", "Social Computing"], { gender: "woman" }),
  P("priya", "Priya Raman", "Senior Research Scientist", "Marina Bay Institute for AI", "SG", "Singapore", "cs", "NW", [9400, 38, 80, 120],
    ["Edge Computing", "Federated Learning", "Wireless Networks"], { gender: "woman" }),
  P("minjun", "Kim Min-jun", "Assistant Professor", "Han River University", "KR", "Seoul", "cs", "AI", [5600, 27, 44, 70],
    ["Embodied AI", "Robot Perception", "Computer Vision"], { gender: "man" }),
  P("oluwaseun", "Oluwaseun Adebayo-Williams", "Lecturer", "Lagos Institute of Advanced Study", "NG", "Lagos", "cs", "AI", [1800, 17, 22, 39],
    ["Natural Language Processing", "Low-Resource Languages", "Speech Recognition"], { gender: "woman" }),
  P("ingrid", "Ingrid Solveig Haugland", "Associate Professor", "Fjordland University", "NO", "Bergen", "cs", "HI", [4300, 26, 40, 61],
    ["Human-Computer Interaction", "Computer-Supported Cooperative Work", "Visualization"], { gender: "woman" }),
  P("rafael", "Rafael Augusto Nogueira da Silva", "PhD Candidate", "Universidade Atlântica do Porto", "PT", "Porto", "cs", "CG", [510, 9, 8, 15],
    ["Neural Rendering", "Gaussian Splatting", "3D Reconstruction"], { gender: "man", adv: "mateo", cohort: 2022, degree: "phd" }),
  P("sebastian", "Sebastián Ortega Villanueva", "Postdoctoral Researcher", "Universidad del Pacífico Sur", "CL", "Santiago", "cs", "CG", [1300, 14, 16, 24],
    ["3D Reconstruction", "Computer Graphics", "Photogrammetry"], { gender: "man", adv: "mateo", cohort: 2011, degree: "phd" }),
  P("emre", "Emre Yıldırım", "Associate Professor", "Anatolian Technical University", "TR", "Ankara", "cs", "SC", [3900, 25, 38, 58],
    ["Adversarial Machine Learning", "Network Security", "Privacy"], { gender: "man" }),
  P("thabo", "Thabo Mokoena", "Senior Lecturer", "University of the Highveld", "ZA", "Johannesburg", "cs", "DB", [2700, 20, 29, 44],
    ["Information Retrieval", "Graph Neural Networks", "Data Mining"], { gender: "man", adv: "tanaka", cohort: 2006, degree: "phd" }),
  P("haruto", "Sato Haruto", "PhD Student", "Kansai Graduate Institute", "JP", "Kyoto", "cs", "DB", [180, 5, 2, 7],
    ["Graph Neural Networks", "Recommender Systems"], { gender: "man", adv: "tanaka", cohort: 2023, degree: "phd" }),
  P("ananya", "Ananya Krishnamurthy", "Assistant Professor", "Deccan Institute of Science", "IN", "Bengaluru", "cs", "AI", [4100, 24, 37, 55],
    ["Natural Language Processing", "Large Language Models", "Evaluation"], { gender: "woman" }),
  P("dewi", "Dewi Lestari Wulandari", "Lecturer", "Universitas Nusantara Raya", "ID", "Yogyakarta", "cs", "HI", [900, 12, 14, 27],
    ["Human-Computer Interaction", "Digital Health", "Accessibility"], { gender: "woman" }),
  P("minh", "Nguyễn Văn Minh", "PhD Student", "Mekong University of Technology", "VN", "Ho Chi Minh City", "cs", "AI", [230, 6, 3, 9],
    ["Reinforcement Learning", "Robot Perception"], { gender: "man" }),
  P("olivia", "Olivia Bennett-Hartley", "Associate Professor", "Maple Ridge University", "CA", "Montréal", "cs", "AI", [8800, 36, 71, 102],
    ["Reinforcement Learning", "Multi-Agent Systems", "Planning"], { gender: "woman" }),
  P("james", "James O'Connor", "Postdoctoral Researcher", "Southern Cross Institute", "AU", "Sydney", "cs", "AI", [1600, 16, 20, 31],
    ["Probabilistic Machine Learning", "Bayesian Deep Learning", "Uncertainty Estimation"], { gender: "man" }),
  P("meiling", "陈美玲 Chen Mei-Ling", "Associate Professor", "Formosa Institute of Technology", "TW", "Taipei", "cs", "CG", [5100, 28, 49, 73],
    ["Computer Graphics", "Physics-Based Animation", "Virtual Reality"], { gender: "woman" }),
  P("grace", "Grace Wanjiru Kamau", "Lecturer", "Mount Kenya University of Science", "KE", "Nairobi", "cs", "MX", [1100, 13, 15, 26],
    ["AI for Health", "Computer Vision", "Mobile Health"], { gender: "woman" }),
  // Other disciplines, so the site doesn't look like a computer-science club.
  P("amara", "Amara Nwosu", "Consultant Haematologist & Senior Lecturer", "University of the Highveld", "ZA", "Johannesburg", "med", "GEN", [5400, 30, 52, 80],
    ["Haematology", "Sickle Cell Disease", "Clinical Trials"], { gender: "woman" }),
  P("elena", "Elena Petrovna Sokolova", "Research Scientist", "Fjordland University", "NO", "Bergen", "earth", "CLIM", [3300, 23, 35, 49],
    ["Climate Modelling", "Arctic Sea Ice", "Ocean–Atmosphere Interaction"], { gender: "woman" }),
  P("farhan", "Farhan Hakimi bin Zulkifli", "Senior Lecturer in Economics", "Lembah Pantai University", "MY", "Kuala Lumpur", "econ", "ECON", [1500, 15, 18, 33],
    ["Development Economics", "Islamic Finance", "Labour Markets"], { gender: "man" }),
];

// Not on Confeine (yet): names added to someone's lineage. claimBy = a demo scholar who says "that's me" (waits for the creator).
const PLACEHOLDERS = [
  { by: "hans", role: "advisor", name: "Friedrich Lindqvist", institution: "Universität Uppsala-Nord", cohort: 1972, degree: "phd" },
  { by: "hans", role: "student", name: "Pieter van den Berg", institution: "Rheinland Technical University", cohort: 2001, degree: "phd" },
  { by: "hans", role: "student", name: "Margarethe Albrecht", institution: "Rheinland Technical University", cohort: 1990, degree: "phd" },
  { by: "aina", role: "student", name: "Farah Nadiah binti Ismail", institution: "Universiti Teknologi Seri Kembangan", cohort: 2019, degree: "master" },
  { by: "aina", role: "student", name: "Lim Jun Hao", institution: "Universiti Teknologi Seri Kembangan", cohort: 2017, degree: "master", claimBy: "junhao" },
  { by: "xiaoyu", role: "student", name: "张子涵", institution: "东湖大学 Eastlake University", cohort: 2021, degree: "phd" },
  { by: "okafor", role: "student", name: "Rosa Ferreira-Mendes", institution: "Northbridge University", cohort: 2018, degree: "phd" },
];

// Friendships beyond advisor links: [a, b, relation ('' = none), confirmed?, who asked]
const FRIENDS = [
  ["aina", "mateo", "coauthor"], ["aina", "lukas", ""], ["aina", "chiamaka", "coauthor"], ["aina", "priya", "coauthor"],
  ["aina", "xiaoyu", "coauthor"], ["aina", "ingrid", "friend"], ["aina", "oluwaseun", "colleague"], ["aina", "dewi", "colleague"],
  ["aina", "farhan", "colleague"], ["aina", "james", ""], ["aina", "olivia", ""], ["aina", "tanaka", ""], ["aina", "youssef", "classmate"],
  ["aina", "junhao", ""], ["aina", "meiling", "friend"], ["aina", "grace", ""], ["aina", "amara", ""],
  ["aina", "minjun", "coauthor", false, "aina"], // I proposed "co-author"; waiting for Min-jun
  ["aina", "ananya", "coauthor", false, "ananya"], // Ananya proposed; waiting for me
  ["aina", "arjun", "student", false, "arjun"], // Arjun says I'm his advisor; I confirm (advisor link)
  ["okafor", "claire", "colleague"], ["okafor", "tanaka", "colleague"], ["okafor", "xiaoyu", "coauthor"], ["okafor", "minjun", ""],
  ["mateo", "meiling", "coauthor"], ["mateo", "rafael", ""], ["mateo", "ingrid", ""], ["lukas", "chiamaka", "classmate"],
  ["lukas", "rafael", "friend"], ["priya", "junhao", "colleague"], ["priya", "james", ""], ["priya", "ananya", "coauthor"],
  ["xiaoyu", "yizhou", "colleague"], ["xiaoyu", "meiling", ""], ["minjun", "minh", ""], ["sofia", "ingrid", "coauthor"],
  ["sofia", "dewi", ""], ["sofia", "olivia", "friend"], ["olivia", "claire", ""], ["ananya", "oluwaseun", "coauthor"],
  ["emre", "qihang", "coauthor"], ["thabo", "amara", "colleague"], ["elena", "ingrid", "colleague"], ["grace", "oluwaseun", ""],
  ["haziq", "weiling", "classmate"], ["haziq", "khadijah", "classmate"], ["weiling", "khadijah", "classmate"], ["haziq", "arjun", ""],
  ["james", "minh", ""], ["youssef", "emre", ""], ["tanaka", "xiaoyu", ""], ["farhan", "dewi", ""],
];
// Friend requests waiting: [from, to]
const REQUESTS = [["emre", "aina"], ["minh", "aina"], ["sebastian", "aina"], ["aina", "claire"], ["haruto", "lukas"], ["grace", "priya"]];

module.exports = { PEOPLE, PLACEHOLDERS, FRIENDS, REQUESTS };
