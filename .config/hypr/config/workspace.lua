hl.workspace_rule({
    workspace = "special:special",
    layout_opts = {
        special_scale_factor = 0.95,
    },
})

hl.on("workspace.created", function(ws)
    if ws and ws.is_empty and (ws.name == "special:special" or ws.addressable_name == "special:special") then
        hl.exec_cmd("kitty")
    end
end)
