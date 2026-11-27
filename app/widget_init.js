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


async function Get_Deals_Stage(deal) {

    const stages = await getPipelineStages(deal.Pipeline);

    console.log("Deal Pipeline:", deal.Pipeline);
    console.log("Deal Current Stage:", deal.Stage);
    console.log("Available Pipeline Stages:", stages);

    if (stages.length === 0) {
        return `<option selected disabled>
            Pipeline stages not found
        </option>`;
    }

    return stages.map(stage => `
        <option
            value="${stage.value}"
            ${stage.value === deal.Stage || stage.label === deal.Stage
                ? "selected"
                : ""}
        >
            ${stage.label}
        </option>
    `).join("");
}





async function getPipelineStages(targetPipeline) {
    try {
        const response = await ZOHO.CRM.META.getLayouts({
            Entity: "Deals"
        });

        console.log("Piplines : " + response );
        const layouts = response.layouts || [];
        

        // Pipeline record se string ya object dono handle karo
        const pipelineName =
            typeof targetPipeline === "string"
                ? targetPipeline
                : targetPipeline?.name ||
                  targetPipeline?.display_value ||
                  targetPipeline?.actual_value ||
                  "";

        console.log("Target Pipeline Raw:", targetPipeline);
        console.log("Target Pipeline Name:", pipelineName);

        for (const layout of layouts) {

            for (const section of (layout.sections || [])) {

                const pipelineField = (section.fields || []).find(
                    field => field.api_name === "Pipeline"
                );

                if (!pipelineField) continue;

                const pipelineOptions =
                    pipelineField.pick_list_values || [];

                console.log(
                    "Pipeline Options:",
                    pipelineOptions
                );

                const matchedPipeline = pipelineOptions.find(
                    pipeline =>
                        pipeline.display_value === pipelineName ||
                        pipeline.actual_value === pipelineName
                );

                if (matchedPipeline) {

                    console.log(
                        "Matched Pipeline:",
                        matchedPipeline
                    );

                    const stages = matchedPipeline.maps || [];

                    return stages.map(stage => ({
                        label: stage.display_value,
                        value: stage.actual_value || stage.display_value
                    }));
                }
            }
        }

        console.error(
            "Pipeline not found in Pipeline field:",
            pipelineName
        );

        return [];

    } catch (error) {
        console.error("getPipelineStages Error:", error);
        return [];
    }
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