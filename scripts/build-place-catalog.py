"""從觀光署發布的景點 ZIP 整理供 TripSync 靜態搜尋的欄位。"""
import json
import re
import sys
from pathlib import Path
from zipfile import ZipFile


SOURCE = "https://data.gov.tw/dataset/7777"
CATEGORIES = {
    2: "culture", 3: "culture", 4: "culture", 5: "culture",
    7: "nature", 11: "nature", 16: "nature", 17: "nature", 19: "nature",
    14: "activity", 20: "activity", 22: "culture",
}

# 高雄旅遊網景點頁的地址與座標（頁內「如何到達」連結）。
KAOHSIUNG = [
    ["khh-11", "蓮池潭風景區", "高雄市", "高雄市左營區蓮潭路", 22.67873, 120.2969,
     "nature", "https://khh.travel/zh-tw/attractions/detail/11/"],
    ["khh-6", "駁二藝術特區", "高雄市", "高雄市鹽埕區大勇路1號", 22.62001, 120.2816,
     "culture", "https://khh.travel/zh-tw/attractions/detail/6/"],
]


def main():
    with ZipFile(sys.argv[1]) as archive:
        data = json.load(archive.open("AttractionList.json"))
    rows = KAOHSIUNG.copy()
    for entry in data["Attractions"]:
        postal = entry.get("PostalAddress") or {}
        city = postal.get("City") or ""
        name = entry["AttractionName"].strip()
        lat, lng = entry.get("PositionLat"), entry.get("PositionLon")
        if not (name and len(name) <= 100 and city and lat and lng):
            continue
        if not (-90 <= lat <= 90 and -180 <= lng <= 180):
            continue
        town = postal.get("Town") or ""
        street = (postal.get("StreetAddress") or "").strip()
        district = city + town
        if street.startswith(city):
            address = street
        elif re.match(r"^[^0-9]{1,5}[區鄉鎮市]", street):
            address = city + street
        else:
            address = district + street
        category = next((CATEGORIES[c] for c in entry.get("AttractionClasses") or []
                         if c in CATEGORIES), "other")
        rows.append([entry["AttractionID"], name, city, address[:240], lat, lng, category, SOURCE])
    target = Path("public/place-catalog-v1.json")
    with target.open("w", encoding="utf-8", newline="\n") as output:
        output.write('{"updatedAt":' + json.dumps(data["UpdateTime"]) + ',"rows":[\n')
        output.write(",\n".join(json.dumps(row, ensure_ascii=False, separators=(",", ":"))
                               for row in rows))
        output.write("\n]}\n")


if __name__ == "__main__":
    main()
