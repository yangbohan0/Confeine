#!/usr/bin/env python3
"""Build data/conferences.json from open sources plus hand-curated entries.

Sources
-------
1. ccf-deadlines (https://github.com/ccfddl/ccf-deadlines, MIT License):
   computer-science conferences with dates, places, ranks and deadlines.
2. data/manual.yml: conferences from any discipline, added by maintainers
   or contributed through the "Add a conference" issue form.

Usage
-----
    python3 scripts/build_data.py --ccfddl path/to/ccf-deadlines
    python3 scripts/build_data.py            # clones ccf-deadlines into a temp dir

Requires PyYAML (pip install pyyaml).
"""
from __future__ import annotations

import argparse
import datetime as dt
import glob
import json
import os
import re
import subprocess
import sys
import tempfile

import yaml

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_DIR = os.path.join(ROOT, "data")
CCFDDL_REPO = "https://github.com/ccfddl/ccf-deadlines.git"

# Only keep conferences that end on or after this many days ago.
KEEP_PAST_DAYS = 365

# --------------------------------------------------------------------------
# Disciplines. Every discipline is listed so the UI is ready for all fields;
# data currently comes mostly from computer science.
# --------------------------------------------------------------------------
FIELDS = [
    {"id": "cs", "zh": "计算机科学", "en": "Computer Science", "subs": [
        {"id": "AI", "zh": "人工智能", "en": "Artificial Intelligence"},
        {"id": "CG", "zh": "图形学与多媒体", "en": "Graphics & Multimedia"},
        {"id": "CT", "zh": "计算机科学理论", "en": "Theory of Computing"},
        {"id": "DB", "zh": "数据库/数据挖掘/信息检索", "en": "Databases, Data Mining & IR"},
        {"id": "DS", "zh": "体系结构/并行与分布/存储", "en": "Architecture, Parallel & Storage"},
        {"id": "HI", "zh": "人机交互与普适计算", "en": "Human-Computer Interaction"},
        {"id": "MX", "zh": "交叉/综合/新兴", "en": "Interdisciplinary & Emerging"},
        {"id": "NW", "zh": "计算机网络", "en": "Computer Networks"},
        {"id": "SC", "zh": "网络与信息安全", "en": "Security & Privacy"},
        {"id": "SE", "zh": "软件工程/系统软件/程序语言", "en": "Software Engineering & PL"},
    ]},
    {"id": "eng", "zh": "工程技术", "en": "Engineering", "subs": [
        {"id": "EE", "zh": "电气与电子", "en": "Electrical & Electronic"},
        {"id": "ME", "zh": "机械工程", "en": "Mechanical"},
        {"id": "CIV", "zh": "土木与建筑", "en": "Civil & Architecture"},
        {"id": "CHE", "zh": "化学工程", "en": "Chemical Engineering"},
        {"id": "BME", "zh": "生物医学工程", "en": "Biomedical Engineering"},
        {"id": "ENER", "zh": "能源与环境工程", "en": "Energy & Environmental"},
        {"id": "AERO", "zh": "航空航天", "en": "Aerospace"},
        {"id": "IND", "zh": "工业与制造", "en": "Industrial & Manufacturing"},
    ]},
    {"id": "math", "zh": "数学与统计", "en": "Mathematics & Statistics", "subs": [
        {"id": "PURE", "zh": "基础数学", "en": "Pure Mathematics"},
        {"id": "APPL", "zh": "应用与计算数学", "en": "Applied & Computational"},
        {"id": "STAT", "zh": "统计学", "en": "Statistics"},
        {"id": "OR", "zh": "运筹学", "en": "Operations Research"},
    ]},
    {"id": "phys", "zh": "物理学与天文学", "en": "Physics & Astronomy", "subs": [
        {"id": "COND", "zh": "凝聚态物理", "en": "Condensed Matter"},
        {"id": "HEP", "zh": "高能与核物理", "en": "High-Energy & Nuclear"},
        {"id": "ASTRO", "zh": "天文与天体物理", "en": "Astronomy & Astrophysics"},
        {"id": "OPT", "zh": "光学与光子学", "en": "Optics & Photonics"},
        {"id": "GEN", "zh": "综合物理", "en": "General Physics"},
    ]},
    {"id": "chem", "zh": "化学与材料", "en": "Chemistry & Materials", "subs": [
        {"id": "GEN", "zh": "综合化学", "en": "General Chemistry"},
        {"id": "MAT", "zh": "材料科学", "en": "Materials Science"},
        {"id": "NANO", "zh": "纳米科学", "en": "Nanoscience"},
        {"id": "POLY", "zh": "高分子", "en": "Polymers"},
    ]},
    {"id": "agri", "zh": "农业与食品", "en": "Agriculture & Food", "subs": [
        {"id": "CROP", "zh": "作物与植物科学", "en": "Crop & Plant Science"},
        {"id": "ANIM", "zh": "畜牧与兽医", "en": "Animal & Veterinary Science"},
        {"id": "FOOD", "zh": "食品科学", "en": "Food Science"},
        {"id": "FOR", "zh": "林业与渔业", "en": "Forestry & Fisheries"},
        {"id": "AGEC", "zh": "农业经济与政策", "en": "Agricultural Economics & Policy"},
    ]},
    {"id": "bio", "zh": "生命科学", "en": "Life Sciences", "subs": [
        {"id": "MOL", "zh": "分子与细胞生物学", "en": "Molecular & Cell Biology"},
        {"id": "GENE", "zh": "遗传与基因组", "en": "Genetics & Genomics"},
        {"id": "ECO", "zh": "生态与进化", "en": "Ecology & Evolution"},
        {"id": "NEURO", "zh": "神经科学", "en": "Neuroscience"},
        {"id": "MICRO", "zh": "微生物学", "en": "Microbiology"},
    ]},
    {"id": "med", "zh": "医学与健康", "en": "Medicine & Health", "subs": [
        {"id": "ONC", "zh": "肿瘤学", "en": "Oncology"},
        {"id": "CARD", "zh": "心血管", "en": "Cardiology"},
        {"id": "NEURO", "zh": "神经病学", "en": "Neurology"},
        {"id": "PH", "zh": "公共卫生与流行病学", "en": "Public Health & Epidemiology"},
        {"id": "PHARM", "zh": "药学", "en": "Pharmacy & Pharmacology"},
        {"id": "SURG", "zh": "外科", "en": "Surgery"},
        {"id": "PED", "zh": "儿科", "en": "Pediatrics"},
        {"id": "NUR", "zh": "护理", "en": "Nursing"},
        {"id": "DENT", "zh": "口腔医学", "en": "Dentistry"},
        {"id": "PSYC", "zh": "精神医学", "en": "Psychiatry"},
        {"id": "GEN", "zh": "内科与综合", "en": "Internal & General Medicine"},
    ]},
    {"id": "earth", "zh": "地球与环境科学", "en": "Earth & Environmental Sciences", "subs": [
        {"id": "GEO", "zh": "地质与地球物理", "en": "Geology & Geophysics"},
        {"id": "CLIM", "zh": "气候与大气", "en": "Climate & Atmosphere"},
        {"id": "OCEAN", "zh": "海洋科学", "en": "Ocean Sciences"},
        {"id": "ENV", "zh": "环境科学与可持续发展", "en": "Environment & Sustainability"},
        {"id": "GIS", "zh": "地理与遥感", "en": "Geography & Remote Sensing"},
    ]},
    {"id": "econ", "zh": "经济与管理", "en": "Economics & Business", "subs": [
        {"id": "ECON", "zh": "经济学", "en": "Economics"},
        {"id": "FIN", "zh": "金融", "en": "Finance"},
        {"id": "MGMT", "zh": "管理学", "en": "Management"},
        {"id": "MKT", "zh": "市场营销", "en": "Marketing"},
        {"id": "ACC", "zh": "会计", "en": "Accounting"},
        {"id": "IS", "zh": "信息系统与运营", "en": "Information Systems & Operations"},
        {"id": "TOUR", "zh": "旅游与酒店管理", "en": "Tourism & Hospitality"},
    ]},
    {"id": "soc", "zh": "社会科学", "en": "Social Sciences", "subs": [
        {"id": "PSY", "zh": "心理学", "en": "Psychology"},
        {"id": "SOC", "zh": "社会学", "en": "Sociology"},
        {"id": "POL", "zh": "政治学与国际关系", "en": "Political Science & IR"},
        {"id": "COMM", "zh": "传播与媒体", "en": "Communication & Media"},
        {"id": "ANTH", "zh": "人类学", "en": "Anthropology"},
        {"id": "GEOG", "zh": "人文地理与城市研究", "en": "Human Geography & Urban Studies"},
    ]},
    {"id": "edu", "zh": "教育学", "en": "Education", "subs": [
        {"id": "HE", "zh": "高等教育", "en": "Higher Education"},
        {"id": "TECH", "zh": "教育技术", "en": "Educational Technology"},
        {"id": "LANG", "zh": "语言教学", "en": "Language Teaching"},
        {"id": "GEN", "zh": "综合教育研究", "en": "Educational Research"},
    ]},
    {"id": "law", "zh": "法学", "en": "Law", "subs": [
        {"id": "INTL", "zh": "国际法", "en": "International Law"},
        {"id": "IP", "zh": "知识产权与科技法", "en": "IP & Technology Law"},
        {"id": "GEN", "zh": "综合法学", "en": "General Law"},
    ]},
    {"id": "hum", "zh": "人文与艺术", "en": "Humanities & Arts", "subs": [
        {"id": "LING", "zh": "语言学", "en": "Linguistics"},
        {"id": "HIST", "zh": "历史学", "en": "History"},
        {"id": "PHIL", "zh": "哲学", "en": "Philosophy"},
        {"id": "LIT", "zh": "文学", "en": "Literature"},
        {"id": "ARTS", "zh": "艺术与设计", "en": "Arts & Design"},
        {"id": "REL", "zh": "宗教研究", "en": "Religious Studies"},
        {"id": "ISL", "zh": "伊斯兰研究", "en": "Islamic Studies"},
    ]},
]
FIELD_IDS = {f["id"] for f in FIELDS}
SUB_IDS = {f["id"]: {s["id"] for s in f["subs"]} for f in FIELDS}

# --------------------------------------------------------------------------
# Countries: ISO 3166-1 alpha-2 -> names and continent.
# --------------------------------------------------------------------------
COUNTRIES = {
    "AE": ("阿联酋", "United Arab Emirates", "AS"), "AR": ("阿根廷", "Argentina", "SA"),
    "AT": ("奥地利", "Austria", "EU"), "AU": ("澳大利亚", "Australia", "OC"),
    "BB": ("巴巴多斯", "Barbados", "NA"), "BE": ("比利时", "Belgium", "EU"),
    "BG": ("保加利亚", "Bulgaria", "EU"), "BR": ("巴西", "Brazil", "SA"),
    "CA": ("加拿大", "Canada", "NA"), "CH": ("瑞士", "Switzerland", "EU"),
    "CL": ("智利", "Chile", "SA"), "CN": ("中国", "China", "AS"),
    "CO": ("哥伦比亚", "Colombia", "SA"), "CR": ("哥斯达黎加", "Costa Rica", "NA"),
    "CY": ("塞浦路斯", "Cyprus", "EU"), "CZ": ("捷克", "Czechia", "EU"),
    "DE": ("德国", "Germany", "EU"), "DK": ("丹麦", "Denmark", "EU"),
    "EE": ("爱沙尼亚", "Estonia", "EU"), "EG": ("埃及", "Egypt", "AF"),
    "ES": ("西班牙", "Spain", "EU"), "FI": ("芬兰", "Finland", "EU"),
    "FR": ("法国", "France", "EU"), "GB": ("英国", "United Kingdom", "EU"),
    "GR": ("希腊", "Greece", "EU"), "HK": ("中国香港", "Hong Kong, China", "AS"),
    "HR": ("克罗地亚", "Croatia", "EU"), "HU": ("匈牙利", "Hungary", "EU"),
    "ID": ("印度尼西亚", "Indonesia", "AS"), "IE": ("爱尔兰", "Ireland", "EU"),
    "IL": ("以色列", "Israel", "AS"), "IN": ("印度", "India", "AS"),
    "IS": ("冰岛", "Iceland", "EU"), "IT": ("意大利", "Italy", "EU"),
    "JP": ("日本", "Japan", "AS"), "KH": ("柬埔寨", "Cambodia", "AS"),
    "KN": ("圣基茨和尼维斯", "Saint Kitts and Nevis", "NA"), "KR": ("韩国", "South Korea", "AS"),
    "LT": ("立陶宛", "Lithuania", "EU"), "LU": ("卢森堡", "Luxembourg", "EU"),
    "LV": ("拉脱维亚", "Latvia", "EU"), "MA": ("摩洛哥", "Morocco", "AF"),
    "MO": ("中国澳门", "Macao, China", "AS"), "MT": ("马耳他", "Malta", "EU"),
    "MX": ("墨西哥", "Mexico", "NA"), "MY": ("马来西亚", "Malaysia", "AS"),
    "NL": ("荷兰", "Netherlands", "EU"), "NO": ("挪威", "Norway", "EU"),
    "NZ": ("新西兰", "New Zealand", "OC"), "PA": ("巴拿马", "Panama", "NA"),
    "PE": ("秘鲁", "Peru", "SA"), "PH": ("菲律宾", "Philippines", "AS"),
    "PL": ("波兰", "Poland", "EU"), "PT": ("葡萄牙", "Portugal", "EU"),
    "QA": ("卡塔尔", "Qatar", "AS"), "RO": ("罗马尼亚", "Romania", "EU"),
    "RS": ("塞尔维亚", "Serbia", "EU"), "SA": ("沙特阿拉伯", "Saudi Arabia", "AS"),
    "SE": ("瑞典", "Sweden", "EU"), "SG": ("新加坡", "Singapore", "AS"),
    "SI": ("斯洛文尼亚", "Slovenia", "EU"), "SK": ("斯洛伐克", "Slovakia", "EU"),
    "TH": ("泰国", "Thailand", "AS"), "TR": ("土耳其", "Türkiye", "AS"),
    "TW": ("中国台湾", "Taiwan, China", "AS"), "UA": ("乌克兰", "Ukraine", "EU"),
    "US": ("美国", "United States", "NA"), "UY": ("乌拉圭", "Uruguay", "SA"),
    "VN": ("越南", "Vietnam", "AS"), "ZA": ("南非", "South Africa", "AF"),
    # Africa
    "ZM": ("赞比亚", "Zambia", "AF"), "KE": ("肯尼亚", "Kenya", "AF"), "NG": ("尼日利亚", "Nigeria", "AF"),
    "GH": ("加纳", "Ghana", "AF"), "ET": ("埃塞俄比亚", "Ethiopia", "AF"), "TZ": ("坦桑尼亚", "Tanzania", "AF"),
    "RW": ("卢旺达", "Rwanda", "AF"), "UG": ("乌干达", "Uganda", "AF"), "SN": ("塞内加尔", "Senegal", "AF"),
    "TN": ("突尼斯", "Tunisia", "AF"), "DZ": ("阿尔及利亚", "Algeria", "AF"), "ZW": ("津巴布韦", "Zimbabwe", "AF"),
    "BW": ("博茨瓦纳", "Botswana", "AF"), "NA": ("纳米比亚", "Namibia", "AF"), "MU": ("毛里求斯", "Mauritius", "AF"),
    "CM": ("喀麦隆", "Cameroon", "AF"), "CI": ("科特迪瓦", "Côte d'Ivoire", "AF"),
    # Asia & Middle East
    "BD": ("孟加拉国", "Bangladesh", "AS"), "PK": ("巴基斯坦", "Pakistan", "AS"), "LK": ("斯里兰卡", "Sri Lanka", "AS"),
    "NP": ("尼泊尔", "Nepal", "AS"), "KZ": ("哈萨克斯坦", "Kazakhstan", "AS"), "UZ": ("乌兹别克斯坦", "Uzbekistan", "AS"),
    "MN": ("蒙古", "Mongolia", "AS"), "BN": ("文莱", "Brunei", "AS"), "MM": ("缅甸", "Myanmar", "AS"), "LA": ("老挝", "Laos", "AS"),
    "OM": ("阿曼", "Oman", "AS"), "KW": ("科威特", "Kuwait", "AS"), "BH": ("巴林", "Bahrain", "AS"), "JO": ("约旦", "Jordan", "AS"),
    "LB": ("黎巴嫩", "Lebanon", "AS"), "IR": ("伊朗", "Iran", "AS"), "IQ": ("伊拉克", "Iraq", "AS"), "MV": ("马尔代夫", "Maldives", "AS"),
    "GE": ("格鲁吉亚", "Georgia", "AS"), "AM": ("亚美尼亚", "Armenia", "AS"), "AZ": ("阿塞拜疆", "Azerbaijan", "AS"),
    # Europe
    "BA": ("波黑", "Bosnia and Herzegovina", "EU"), "ME": ("黑山", "Montenegro", "EU"), "MK": ("北马其顿", "North Macedonia", "EU"),
    "AL": ("阿尔巴尼亚", "Albania", "EU"), "MD": ("摩尔多瓦", "Moldova", "EU"), "MC": ("摩纳哥", "Monaco", "EU"),
    "LI": ("列支敦士登", "Liechtenstein", "EU"),
    # Americas & Oceania
    "EC": ("厄瓜多尔", "Ecuador", "SA"), "BO": ("玻利维亚", "Bolivia", "SA"), "PY": ("巴拉圭", "Paraguay", "SA"),
    "VE": ("委内瑞拉", "Venezuela", "SA"), "CU": ("古巴", "Cuba", "NA"), "DO": ("多米尼加", "Dominican Republic", "NA"),
    "PR": ("波多黎各", "Puerto Rico", "NA"), "GT": ("危地马拉", "Guatemala", "NA"), "JM": ("牙买加", "Jamaica", "NA"),
    "TT": ("特立尼达和多巴哥", "Trinidad and Tobago", "NA"), "FJ": ("斐济", "Fiji", "OC"), "PG": ("巴布亚新几内亚", "Papua New Guinea", "OC"),
}
CONTINENTS = {
    "AS": ("亚洲", "Asia"), "EU": ("欧洲", "Europe"), "NA": ("北美洲", "North America"),
    "SA": ("南美洲", "South America"), "OC": ("大洋洲", "Oceania"), "AF": ("非洲", "Africa"),
}

# Free-text country (lower-case) -> ISO code. English names are added below.
COUNTRY_ALIASES = {
    "usa": "US", "u.s.a.": "US", "us": "US", "united states of america": "US",
    "uk": "GB", "england": "GB", "scotland": "GB", "wales": "GB", "northern ireland": "GB",
    "great britain": "GB", "the netherlands": "NL", "holland": "NL",
    "korea": "KR", "republic of korea": "KR", "south korea": "KR",
    "czech republic": "CZ", "turkey": "TR", "türkiye": "TR", "turkiye": "TR",
    "hong kong": "HK", "hong kong sar": "HK", "hong kong disneyland": "HK", "hksar": "HK",
    "macau": "MO", "macao": "MO", "taiwan": "TW", "uae": "AE",
    "st. kitts": "KN", "st kitts": "KN", "singapore expo": "SG",
    "viet nam": "VN", "mainland china": "CN", "p.r. china": "CN", "prc": "CN",
}
for _code, (_zh, _en, _c) in COUNTRIES.items():
    COUNTRY_ALIASES.setdefault(_en.lower(), _code)
    COUNTRY_ALIASES.setdefault(_zh, _code)

US_STATES = {
    "alabama", "alaska", "arizona", "arkansas", "california", "colorado", "connecticut",
    "delaware", "florida", "georgia", "hawaii", "idaho", "illinois", "indiana", "iowa",
    "kansas", "kentucky", "louisiana", "maine", "maryland", "massachusetts", "michigan",
    "minnesota", "mississippi", "missouri", "montana", "nebraska", "nevada",
    "new hampshire", "new jersey", "new mexico", "new york", "north carolina",
    "north dakota", "ohio", "oklahoma", "oregon", "pennsylvania", "rhode island",
    "south carolina", "south dakota", "tennessee", "texas", "utah", "vermont",
    "virginia", "washington", "west virginia", "wisconsin", "wyoming", "dc", "d.c.",
    "washington dc", "washington, dc",
    "al", "ak", "az", "ar", "ca", "co", "ct", "de", "fl", "ga", "hi", "id", "il", "in",
    "ia", "ks", "ky", "la", "me", "md", "ma", "mi", "mn", "ms", "mo", "mt", "ne", "nv",
    "nh", "nj", "nm", "ny", "nc", "nd", "oh", "ok", "or", "pa", "ri", "sc", "sd", "tn",
    "tx", "ut", "vt", "va", "wa", "wv", "wi", "wy",
}
# Two-letter state codes that collide with country names are only treated as US
# states when they are written in upper case (e.g. "San Diego, CA").
CANADIAN_PROVINCES = {"ontario", "quebec", "québec", "british columbia", "alberta",
                      "nova scotia", "manitoba", "bc", "on", "qc"}
CHINESE_PROVINCES = {"guangdong", "zhejiang", "jiangsu", "sichuan", "hubei", "shandong",
                     "fujian", "yunnan", "hainan", "shaanxi", "hunan", "anhui", "henan"}

# Lower-case city -> country, shared with the tracker (server/tracker/cities.js).
CITY_TO_COUNTRY = dict(re.findall(r'^\s*"([^"]+)":\s*"([A-Z]{2})"', open(os.path.join(ROOT, "server", "tracker", "cities.js"), encoding="utf-8").read(), re.M))

# Places given as a city only.
CITY_COUNTRY = {"mexico city": "MX", "hsinchu": "TW", "taipei": "TW", "macau": "MO"}


def clean_place_part(s: str) -> str:
    s = re.sub(r"\(.*?\)", "", s)
    s = re.sub(r"\s*(?:\band\b|&|/|\+)\s*(?:online|virtual|hybrid)\b", "", s, flags=re.I)
    s = re.sub(r"\b(?:online|virtual|hybrid)\s*(?:\band\b|&|/|\+)\s*", "", s, flags=re.I)
    return s.strip(" .;/-")


def parse_place(place) -> dict:
    """Return {city, country, mode} from a free-text place."""
    if not place:
        return {"city": None, "country": None, "mode": "tbd"}
    text = str(place).strip()
    # Several venues ("Sydney, Australia; Atlanta, USA; Paris, France"): the first is the main one.
    text = re.split(r";|\s+and\s+(?=[^,]+,)", text)[0].strip()
    low = text.lower()
    mode = "hybrid" if "hybrid" in low or ("online" in low and "," in low) else "in-person"
    if low in ("virtual", "online", "virtual conference", "online event"):
        return {"city": None, "country": None, "mode": "online"}
    if low in ("tbd", "tba", "none", "") or low.startswith("tbd"):
        return {"city": None, "country": None, "mode": "tbd"}

    parts = [clean_place_part(p) for p in re.split(r"[,，]", text)]
    parts = [p for p in parts if p and p.lower() not in ("hybrid", "online", "virtual", "in-person", "in person")]
    country = None
    for raw in reversed(parts):
        key = raw.lower()
        if key in COUNTRY_ALIASES:
            country = COUNTRY_ALIASES[key]
            break
        if key in US_STATES and (len(key) > 2 or raw.isupper()):
            country = "US"
            break
        if key in CANADIAN_PROVINCES:
            country = "CA"
            break
        if key in CHINESE_PROVINCES:
            country = "CN"
            break
    city = parts[0] if parts else None
    if city:
        # "San Diego Convention Center" -> "San Diego", but only when what is left is a city we know.
        bare = re.sub(r"\s+(?:convention|exhibition|conference|congress)?\s*(?:center|centre)$", "", city, flags=re.I).strip()
        if bare.lower() in CITY_TO_COUNTRY:
            city = bare
        # Hong Kong, Macao and Taiwan cities have their own region codes ("Hong Kong, China" -> HK).
        own = CITY_TO_COUNTRY.get(city.lower())
        if own in ("HK", "MO", "TW"):
            country = own
    if country is None and city:
        country = CITY_COUNTRY.get(city.lower())
    if city and country and COUNTRY_ALIASES.get(city.lower()) == country:
        city = city if country in ("SG", "HK", "MO", "LU") else None
    return {"city": city, "country": country, "mode": mode}


MONTHS = {m: i + 1 for i, m in enumerate(
    ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"])}
TOKEN_RE = re.compile(r"[A-Za-z]+|\d+")


def parse_date_range(text, fallback_year: int):
    """Parse strings like 'June 28 - July 1, 2027' into (start, end) dates."""
    if not text:
        return None
    tokens = TOKEN_RE.findall(re.sub(r"\(.*?\)", " ", str(text)))
    month = None
    found = []  # [month, day, year or None]
    for t in tokens:
        if t.isdigit() and len(t) == 4:
            # A year applies to every date written before it that has none yet,
            # e.g. "Dec 30, 2026 - Jan 2, 2027".
            group = [f for f in found if f[2] is None]
            for f in group:
                f[2] = int(t)
            # "Dec 30 - Jan 2, 2027": months wrap inside one group, so the
            # dates before the wrap belong to the previous year.
            for i in range(1, len(group)):
                if group[i][0] < group[i - 1][0]:
                    for f in group[:i]:
                        f[2] -= 1
                    break
        elif t.isdigit():
            if month and 1 <= int(t) <= 31:
                found.append([month, int(t), None])
        elif t[:3].lower() in MONTHS:
            month = MONTHS[t[:3].lower()]
    dates = []
    for m, d, y in found:
        try:
            dates.append(dt.date(y or fallback_year, m, d))
        except ValueError:
            pass
    return (min(dates), max(dates)) if dates else None


TZ_RE = re.compile(r"^(?:UTC|GMT)\s*([+-]\d{1,2})?(?::?(\d{2}))?$", re.I)
TZ_NAMES = {"aoe": -12, "pt": -8, "pst": -8, "pdt": -7, "et": -5, "est": -5, "edt": -4,
            "cet": 1, "cest": 2, "bst": 1, "jst": 9, "cst": -6}


def deadline_to_utc(value, tz):
    """Convert 'YYYY-MM-DD HH:MM:SS' in the given zone to an ISO UTC string."""
    if not value or str(value).upper() in ("TBD", "TBA"):
        return None
    try:
        local = dt.datetime.strptime(str(value).strip(), "%Y-%m-%d %H:%M:%S")
    except ValueError:
        try:
            local = dt.datetime.strptime(str(value).strip(), "%Y-%m-%d").replace(hour=23, minute=59, second=59)
        except ValueError:
            return None
    tzs = str(tz or "AoE").strip()
    offset = TZ_NAMES.get(tzs.lower())
    if offset is None:
        m = TZ_RE.match(tzs)
        offset = int(m.group(1) or 0) if m else -12
    return (local - dt.timedelta(hours=offset)).strftime("%Y-%m-%dT%H:%M:%SZ")


def load_ccfddl(path: str, today: dt.date):
    out, warnings = [], []
    for f in sorted(glob.glob(os.path.join(path, "conference", "*", "*.yml"))):
        try:
            items = yaml.safe_load(open(f, encoding="utf-8")) or []
        except yaml.YAMLError as e:
            warnings.append(f"YAML error in {f}: {e}")
            continue
        for c in items:
            rank = c.get("rank") or {}
            for x in c.get("confs") or []:
                year = x.get("year")
                if not isinstance(year, int) or year < today.year - 1:
                    continue
                rng = parse_date_range(x.get("date"), year)
                if not rng:
                    warnings.append(f"unparsed date: {c.get('title')} {year}: {x.get('date')!r}")
                    continue
                start, end = rng
                if (today - end).days > KEEP_PAST_DAYS:
                    continue
                place = parse_place(x.get("place"))
                if place["country"] is None and place["mode"] not in ("online", "tbd"):
                    warnings.append(f"unknown country: {c.get('title')} {year}: {x.get('place')!r}")
                deadlines = []
                for t in x.get("timeline") or []:
                    for key, label in (("abstract_deadline", "abstract"), ("deadline", "paper")):
                        utc = deadline_to_utc(t.get(key), x.get("timezone"))
                        if utc:
                            deadlines.append({"type": label, "utc": utc,
                                              "note": str(t.get("comment") or "").strip()})
                deadlines.sort(key=lambda d: d["utc"])
                out.append({
                    "id": str(x.get("id") or f"{c['title']}{year}").lower(),
                    "acronym": str(c.get("title")),
                    "name": str(c.get("description") or c.get("title")).strip(),
                    "year": year,
                    "field": "cs",
                    "sub": c.get("sub"),
                    "start": start.isoformat(),
                    "end": end.isoformat(),
                    "dateText": str(x.get("date") or ""),
                    "placeText": str(x.get("place") or ""),
                    **place,
                    "link": x.get("link"),
                    "deadlines": deadlines,
                    "rank": {k: str(v) for k, v in rank.items() if v and str(v) not in ("N", "None")},
                    "source": "ccfddl",
                })
    return out, warnings


def load_blocklist():
    path = os.path.join(DATA_DIR, "blocklist.json")
    if not os.path.exists(path):
        return set(), []
    b = json.load(open(path, encoding="utf-8"))
    return {d.lower() for d in b.get("domains", [])}, [o.lower() for o in b.get("organizers", [])]


BLOCKED_DOMAINS, BLOCKED_ORGS = load_blocklist()


def is_blocked(link, organizer, name):
    host = ""
    if link:
        m = re.match(r"https?://([^/:]+)", str(link).strip(), re.I)
        host = m.group(1).lower() if m else ""
    if any(host == d or host.endswith("." + d) for d in BLOCKED_DOMAINS):
        return True
    text = f"{organizer or ''} {name or ''}".lower()
    return any(o in text for o in BLOCKED_ORGS)


def slug(s):
    return re.sub(r"[^a-z0-9]+", "", str(s).lower())


def load_manual(path: str, today: dt.date, label: str = "manual"):
    if not os.path.exists(path):
        return [], []
    items = yaml.safe_load(open(path, encoding="utf-8")) or []
    out, warnings = [], []
    fname = os.path.basename(path)
    for i, c in enumerate(items):
        where = f"{fname} entry {i + 1} ({c.get('acronym') or c.get('name')})"
        try:
            start = dt.date.fromisoformat(str(c["start"]))
            end = dt.date.fromisoformat(str(c.get("end") or c["start"]))
        except (KeyError, ValueError):
            warnings.append(f"{where}: start/end must be YYYY-MM-DD")
            continue
        if (today - end).days > KEEP_PAST_DAYS:
            continue
        field = c.get("field")
        if field not in FIELD_IDS:
            warnings.append(f"{where}: unknown field {field!r}")
            continue
        sub = c.get("sub")
        if sub and sub not in SUB_IDS[field]:
            warnings.append(f"{where}: unknown sub-field {sub!r}, ignored")
            sub = None
        if end < start:
            warnings.append(f"{where}: end is before start")
            continue
        if is_blocked(c.get("link"), c.get("organizer"), c.get("name")):
            warnings.append(f"{where}: organizer is on the predatory blocklist, skipped")
            continue
        country = c.get("country")
        if country and country not in COUNTRIES:
            country = COUNTRY_ALIASES.get(str(country).lower())
            if not country:
                warnings.append(f"{where}: unknown country {c.get('country')!r}")
        deadlines = []
        for d in c.get("deadlines") or []:
            utc = deadline_to_utc(d.get("date"), d.get("timezone"))
            if utc:
                deadlines.append({"type": d.get("type", "paper"), "utc": utc, "note": d.get("note", "")})
        # "ASCO 2027" -> acronym "ASCO"; the site adds the year itself.
        acronym = re.sub(r"\s*['’]?(19|20)\d\d\s*$", "", str(c.get("acronym") or c.get("name") or "")).strip()
        out.append({
            "id": str(c.get("id") or f"{slug(acronym) or 'conf'}{start.year}").lower(),
            "acronym": acronym,
            "name": str(c.get("name") or acronym).strip(),
            "organizer": c.get("organizer"),
            "year": start.year,
            "field": field,
            "sub": sub,
            "start": start.isoformat(),
            "end": end.isoformat(),
            "dateText": "",
            "placeText": ", ".join(p for p in [c.get("city"), c.get("country")] if p),
            "city": c.get("city"),
            "country": country,
            "mode": c.get("mode", "in-person"),
            "link": c.get("link"),
            "deadlines": sorted(deadlines, key=lambda d: d["utc"]),
            "rank": c.get("rank") or {},
            "image": c.get("image"),
            "verifiedAt": c.get("source"),
            "source": label,
        })
        # No official website: say where the facts come from, what is unconfirmed, and how to reach the organizers.
        notice = {k: v for k, v in {
            "kind": c.get("source_kind"),
            "note": c.get("source_note"),
            "contact": c.get("contact"),
            "unconfirmed": [x.strip() for x in (c.get("unconfirmed") or []) if str(x).strip()] if isinstance(c.get("unconfirmed"), list)
            else [x.strip() for x in str(c.get("unconfirmed") or "").split(",") if x.strip()],
        }.items() if v}
        if notice:
            out[-1]["notice"] = notice
    return out, warnings


def ensure_ccfddl(path: str | None) -> str:
    if path:
        return path
    tmp = tempfile.mkdtemp(prefix="ccfddl-")
    subprocess.run(["git", "clone", "--depth", "1", CCFDDL_REPO, tmp], check=True)
    return tmp


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--ccfddl", help="path to a local clone of ccf-deadlines")
    ap.add_argument("--today", help="override today's date (YYYY-MM-DD)")
    ap.add_argument("--strict", action="store_true", help="exit 1 if any warning is raised")
    args = ap.parse_args()
    today = dt.date.fromisoformat(args.today) if args.today else dt.date.today()

    ccf, w1 = load_ccfddl(ensure_ccfddl(args.ccfddl), today)
    manual, w2 = load_manual(os.path.join(DATA_DIR, "manual.yml"), today)
    # Flagship conferences of learned societies, verified against official websites.
    for path in sorted(glob.glob(os.path.join(DATA_DIR, "curated", "*.yml"))):
        items, w = load_manual(path, today, "curated")
        manual += items
        w2 += w
    # Skip a curated entry when the automatic source already lists the same conference.
    # An entry that reuses an imported id on purpose corrects that conference and is always kept.
    known = {(slug(c["acronym"]), c["start"]) for c in ccf}
    ccf_ids = {c["id"] for c in ccf}
    dupes = [c for c in manual if (slug(c["acronym"]), c["start"]) in known and c["id"] not in ccf_ids]
    manual = [c for c in manual if (slug(c["acronym"]), c["start"]) not in known or c["id"] in ccf_ids]
    for c in manual:
        if c["id"] in ccf_ids:
            c["source"] = "ccfddl"  # a correction stays in the same conference series (server/registry.js seriesKeyFor)
    w2 += [f"duplicate of an imported conference, skipped: {c['acronym']} {c['start']}" for c in dupes]
    # The same meeting listed twice (e.g. by two disciplines) is kept once; different
    # meetings that share an acronym and year get the field added to their id.
    seen, unique = {}, []
    for c in manual:
        key = (slug(c["acronym"]), c["start"], slug(c.get("city") or ""))
        if key in seen:
            w2.append(f"same conference listed twice, kept the first: {c['acronym']} {c['start']}")
            continue
        seen[key] = c
        unique.append(c)
    ids = {}
    for c in unique:
        ids.setdefault(c["id"], []).append(c)
    for same in ids.values():
        if len(same) > 1:
            for c in same:
                c["id"] = f"{c['id']}-{c['field']}"
    manual = unique

    # Manual entries override imported ones with the same id.
    merged = {c["id"]: c for c in ccf}
    merged.update({c["id"]: c for c in manual})
    confs = sorted(merged.values(), key=lambda c: (c["start"], c["acronym"].lower()))

    # Promotional images found by scripts/fetch_images.py (keyed by website).
    images_path = os.path.join(DATA_DIR, "images.json")
    images = json.load(open(images_path, encoding="utf-8")) if os.path.exists(images_path) else {}
    for c in confs:
        if c.get("image"):
            continue  # set by hand in manual.yml
        found = images.get(c.get("link") or "")
        c["image"] = found["url"] if found and found.get("status") == "ok" else None

    used = {c["country"] for c in confs if c["country"]}
    data = {
        "generated": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "sources": [
            {"id": "ccfddl", "name": "CCF Deadlines", "url": "https://github.com/ccfddl/ccf-deadlines",
             "license": "MIT"},
            {"id": "curated", "name": "Learned-society flagship meetings, verified on official websites", "url": None, "license": None},
            {"id": "manual", "name": "Maintainer additions", "url": None, "license": None},
        ],
        "fields": FIELDS,
        "continents": {k: {"zh": v[0], "en": v[1]} for k, v in CONTINENTS.items()},
        "countries": {k: {"zh": v[0], "en": v[1], "continent": v[2]} for k, v in sorted(COUNTRIES.items())},
        "conferences": confs,
    }
    os.makedirs(DATA_DIR, exist_ok=True)
    out_path = os.path.join(DATA_DIR, "conferences.json")
    with open(out_path, "w", encoding="utf-8") as fh:
        json.dump(data, fh, ensure_ascii=False, separators=(",", ":"))
        fh.write("\n")

    warnings = w1 + w2
    for w in warnings:
        print("warning:", w, file=sys.stderr)
    print(f"wrote {len(confs)} conferences ({len(ccf)} ccfddl, {len(manual)} manual), "
          f"{len(used)} countries, {len(warnings)} warnings -> {os.path.relpath(out_path, ROOT)}")
    if args.strict and warnings:
        sys.exit(1)


if __name__ == "__main__":
    main()
