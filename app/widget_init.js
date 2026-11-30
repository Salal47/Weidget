let currentContactId = null;
let contact = null;
let list_of_Deals = [];
let Task = null;

let current_page = 1;
const page_size = 5;

let more_deals_available = true;
let is_loading = false;


console.log("EXcution Started ! ");
ZOHO.embeddedApp.on("PageLoad", async (data) => {

    currentContactId = data.EntityId[0];

    current_page = 1;
    list_of_Deals = [];
    more_deals_available = true;

    document.querySelector(".deal-list").innerHTML = "";

    const button = document.getElementById("loadMoreBtn");
    button.style.display = "block";
    button.innerText = "Load More";

    contact = await getContactDetails(currentContactId);
    Task = await getContactTasks(currentContactId);

    updateContact(contact, Task);

    await loadMoreDeals();

});

ZOHO.embeddedApp.init();
ZOHO.embeddedApp.init();


function updateContact(contact , task){
    
    document.getElementById("contact-name").innerText =
        contact.Full_Name || "N/A";

    document.getElementById("contact-email").innerText =
        contact.Email || "N/A";

    document.getElementById("contact-phone").innerText =
        contact.Mobile || "N/A";

    document.getElementById("contact-account").innerText =
        contact.Account_Name?.name || "N/A";

    document.getElementById("contact-owner").innerText =
        contact.Owner?.name || "N/A";
    
    const opened_task= task.length - task.filter(a => a.Status == "Completed").length;
    console.log()
    document.getElementById("Open-task-value").innerText =
        opened_task || "0";
    

}


async function EmbededDealList(deals){
        let deal_list = document.querySelector(".deal-list");
        All_deal_HTML = deals.map((deal)=> {
            return `<div class="deal-item">

                    <div class="deal-info">
                        <div class="deal-name">
                            ${deal.Deal_Name}
                        </div>

                        <div class="deal-date">
                            Closing:${deal.Closing_Date}

                        </div>
                    </div>

                    <div class="amount"> ${deal.Amount}</div>

            <select class="stage" data-old-stage="${deal.Stage}" onchange="updateDealStage(this, '${deal.id}')">
                ${deal.StageHtml};
            </select>

           </div>`
        }).join(' ');
        
    deal_list.insertAdjacentHTML("beforeend", All_deal_HTML);
}

async function getDeals(data){
    const response = await ZOHO.CRM.API.getRelatedRecords({Entity:"Contacts",RecordID:data.EntityId[0],RelatedList:"Deals",page:1,per_page:200});
    console.log("Deals" , response.data);
    if(response.data && response.data.length > 0 ){
        return response.data;
    }
    return null;
}

async function PrintDealsOnPage(dealsToRender) {

    const summarTag = document.querySelector(".summary");

    if (!list_of_Deals || list_of_Deals.length === 0) {
        summarTag.innerHTML = "<p>No Deals Found!</p>";
        return;
    }

    const newdeals = await Promise.all(
        dealsToRender.map(async (deal) => {
            deal.StageHtml = await Get_Deals_Stage(deal);
            return deal;
        })
    );

    const total_deals_amount = list_of_Deals.reduce((total, deal) => {
        if (deal.Stage === "Closed Won") {
            return total + (Number(deal.Amount) || 0);
        }
        return total;
    }, 0);

    const total_Open = list_of_Deals.filter(deal =>
        deal.Stage !== "Closed Won" &&
        deal.Stage !== "Closed Lost"
    ).length;

    summarTag.innerHTML = `
        <div class="summary-card">
            <p>Total Deals Loaded</p>
            <h3>${list_of_Deals.length}</h3>
        </div>

        <div class="summary-card">
            <p>Open Deals</p>
            <h3>${total_Open}</h3>
        </div>

        <div class="summary-card">
            <p>Total Revenue Won</p>
            <h3 id="Revenue_Won">$ ${total_deals_amount}</h3>
        </div>
    `;

    await EmbededDealList(newdeals);
}


/* ================= PIPELINE -> STAGES (fixed logic) ================= */

let layoutsCache = null;     // Deals layouts sirf ek dafa fetch honge
const stageCache = {};       // "layoutId|pipelineName" -> [{label, value}]

const norm = (v) => String(v ?? "").trim().toLowerCase();

function pipelineNameOf(p) {
    if (!p) return "";
    if (typeof p === "string") return p;
    return p.name || p.display_value || p.actual_value || "";
}

function findField(layout, apiName) {
    return (layout.sections || [])
        .flatMap((s) => s.fields || [])
        .find((f) => f.api_name === apiName);
}

// maps ki do shapes hoti hain:
//  1) [{ api_name:"Stage", pick_list_values:[{display_value, actual_value, sequence_number}] }]
//  2) [{ display_value, id, sequence_number }]
function stagesFromMaps(maps) {
    const raw = [];
    for (const m of maps || []) {
        if (Array.isArray(m.pick_list_values) && m.pick_list_values.length) {
            raw.push(...m.pick_list_values);
        } else {
            raw.push(m);
        }
    }
    return raw
        .map((s) => ({
            label: s.display_value ?? s.name ?? s.actual_value,
            value: s.actual_value ?? s.display_value ?? s.name,
            seq: s.sequence_number ?? 0
        }))
        .filter((s) => s.label)
        .sort((a, b) => a.seq - b.seq)
        .map(({ label, value }) => ({ label, value }));
}

async function getDealLayouts() {
    if (layoutsCache) return layoutsCache;
    try {
        const res = await ZOHO.CRM.META.getLayouts({ Entity: "Deals" });
        layoutsCache = res?.layouts || res?.data?.layouts || [];
    } catch (e) {
        console.error("getLayouts Error:", e);
        layoutsCache = [];
    }
    return layoutsCache;
}

async function getStagesForDeal(deal) {
    const name = pipelineNameOf(deal.Pipeline);
    const layoutId = deal.Layout?.id;
    const key = `${layoutId || ""}|${name}`;
    if (stageCache[key]) return stageCache[key];

    const layouts = await getDealLayouts();

    // pehle deal ka apna layout, phir baaki
    const ordered = [
        ...layouts.filter((l) => l.id === layoutId),
        ...layouts.filter((l) => l.id !== layoutId)
    ];

    let stages = [];

    // 1) Pipeline.pick_list_values[].maps
    if (name) {
        for (const layout of ordered) {
            const field = findField(layout, "Pipeline");
            if (!field) continue;
            const match = (field.pick_list_values || []).find(
                (p) => norm(p.display_value) === norm(name) ||
                       norm(p.actual_value) === norm(name)
            );
            if (match) {
                stages = stagesFromMaps(match.maps);
                break;
            }
        }
    }

    // 2) sirf us deal ke layout ke saath dobara try
    if (!stages.length && name && layoutId) {
        try {
            const one = await ZOHO.CRM.META.getLayouts({ Entity: "Deals", LayoutId: layoutId });
            const f = findField((one?.layouts || [])[0] || {}, "Pipeline");
            const m = (f?.pick_list_values || []).find(
                (p) => norm(p.display_value) === norm(name) ||
                       norm(p.actual_value) === norm(name)
            );
            stages = stagesFromMaps(m?.maps);
        } catch (e) {
            console.error("getLayouts(LayoutId) Error:", e);
        }
    }

    // 3) pipeline nahi mila -> normal Stage picklist
    if (!stages.length) {
        for (const layout of ordered) {
            const field = findField(layout, "Stage");
            if (field?.pick_list_values?.length) {
                stages = field.pick_list_values.map((s) => ({
                    label: s.display_value,
                    value: s.actual_value || s.display_value
                }));
                break;
            }
        }
    }

    stageCache[key] = stages;
    return stages;
}

async function Get_Deals_Stage(deal) {

    let stages = await getStagesForDeal(deal);

    // current stage hamesha dropdown mein ho
    const hasCurrent = stages.some(
        (s) => norm(s.value) === norm(deal.Stage) || norm(s.label) === norm(deal.Stage)
    );
    if (!hasCurrent && deal.Stage) {
        stages = [{ label: deal.Stage, value: deal.Stage }, ...stages];
    }

    if (stages.length === 0) {
        return `<option selected disabled>
            Pipeline stages not found
        </option>`;
    }

    return stages.map(stage => `
        <option
            value="${stage.value}"
            ${norm(stage.value) === norm(deal.Stage) || norm(stage.label) === norm(deal.Stage)
                ? "selected"
                : ""}
        >
            ${stage.label}
        </option>
    `).join("");
}



async function getContactDetails(contactId) {

    try {

        const response = await ZOHO.CRM.API.getRecord({
            Entity: "Contacts",
            RecordID: contactId
        });

        if (response.data && response.data.length > 0) {
            return response.data[0];
        }

        return null;

    } catch (error) {

        console.error("Contact Fetch Error:", error);
        return null;

    }
}

function calulate_the_Revenue(deals){
    const total_deals_amount = list_of_Deals.reduce((total, deal) => {
        if (deal.Stage === "Closed Won") {
            return total + (Number(deal.Amount) || 0);
        }
        return total;
    }, 0);

}

async function updateDealStage(element, deal_id) {

    const newStage = element.value;
    const oldStage = element.getAttribute("data-old-stage");
    console.log("oldStage! ====  " , oldStage);
    element.setAttribute("data-old-stage", newStage);

    console.log("Deal ID:", deal_id);
    console.log("New Stage:", newStage);

    const config = {
        Entity: "Deals",
        APIData: {
            id: deal_id,
            Stage: newStage
        }
    };

    try {

        const response = await ZOHO.CRM.API.updateRecord(config);

        console.log("Deal Updated:", response);

        if (response.data[0].code === "SUCCESS") {
            console.log("Stage Updated Successfully!");
            alert("Stage Updated Successfully!")
            let d = list_of_Deals.filter((deal) => deal.id == deal_id)[0];
            d.Stage =newStage;
            rev = document.getElementById("Revenue_Won");
            let new_rev = parseFloat(rev.innerText.replace("$" , ""));
            console.log("Innter Text = " ,parseInt(rev.innerText.replace("$" , "")) , "Amount : " , parseInt(d.Amount))
            if (newStage == "Closed Won"){
                console.log("Hit new Stage");
                new_rev = parseFloat(rev.innerText.replace("$" , "")) +  parseFloat(d.Amount);
                console.log("new_rev " ,new_rev);
            }
            else if (oldStage == "Closed Won"){
                console.log("Hit Old Stage");
                new_rev = parseFloat(rev.innerText.replace("$" , "")) -  parseFloat(d.Amount);
            }
            rev.innerText = "$" +`${new_rev} `;
        } else {
            element.value = oldStage;
            alert("Stage Updated Failed!")
            console.log("Update Failed:", response.data[0]);

        }

    } catch (error) {

            console.error(
            "Zoho Update Error:",
            JSON.stringify(error.data, null, 2)
        );

    }
}
async function getContactTasks(contactId) {

    try {
        const response = await ZOHO.CRM.API.getRelatedRecords({
            Entity: "Contacts",
            RecordID: contactId,
            RelatedList: "Tasks",
            page: 1,
            per_page: 200
        });
        if (response.data && response.data.length > 0) {
            console.log(response.data)
            return response.data;
        }

        return [];

    } catch (error) {
        console.error("Error fetching Tasks:", error);
        return [];
    }
}
console.log("EXcution Ends  ! ");


async function loadMoreDeals() {

    if (is_loading || !more_deals_available) {
        return;
    }

    is_loading = true;

    const button = document.getElementById("loadMoreBtn");

    button.innerText = "Loading...";
    button.disabled = true;

    try {

        const response = await ZOHO.CRM.API.getRelatedRecords({
            Entity: "Contacts",
            RecordID: currentContactId,
            RelatedList: "Deals",
            page: current_page,
            per_page: page_size
        });

        const deals = response.data || [];

        console.log("Fetched Deals:", deals);

        if (deals.length > 0) {

            list_of_Deals.push(...deals);

            await PrintDealsOnPage(deals);

            current_page++;
        }

        more_deals_available =
            response.info?.more_records === true;

        if (!more_deals_available) {

            button.style.display = "none";

        } else {

            button.style.display = "block";
            button.innerText = "Load More";
        }

    } catch (error) {

        console.error("Load More Error:", error);

        button.innerText = "Try Again";

    } finally {

        is_loading = false;
        button.disabled = false;
    }
}