(function(){
var start=Date.parse('2026-12-31T17:00:00Z'),end=Date.parse('2027-01-05T16:00:00Z'),now=Date.now();
if(now<start||now>=end)return;
var d=document.createElement('div');
d.style.cssText='background:#d9a441;color:#10233a;text-align:center;padding:14px 16px;font:600 1rem/1.7 system-ui,Segoe UI,Arial,sans-serif';
d.innerHTML='<div>New Year offer: the cathodic protection course for USD 9.99 until 5 January.</div><div dir="rtl" lang="ar">عرض السنة الجديدة: كورس الحماية الكاثودية بـ 9.99 دولار لحد 5 يناير.</div><a href="https://www.udemy.com/course/practical-cathodic-protection-for-pipelines-and-tanks/?couponCode=CP-NEWYEAR-999" style="display:inline-block;margin-top:6px;background:#0b2a4a;color:#fff;padding:8px 18px;border-radius:8px;text-decoration:none">Get the course / ادخل الكورس</a>';
document.body.insertBefore(d,document.body.firstChild);
})();
