<%# basics.tpl - variables, filters, if / elif / else, tests, set. See basics.md %>
name:            <%= name %>
upper:           <%= name | upper %>
lower:           <%= name | lower %>
title:           <%= name | title %>
capitalize:      <%= name | capitalize %>
replace:         <%= name | replace("o", "0") %>
length:          <%= name | length %>
reversed:        <%= name | reverse %>
trim + upper:    [<%= padded | trim | upper %>]
nested field:    <%= user.address.city %>
index of array:  <%= tags[0] %> / last: <%= tags[-1] %>
default:         <%= nickname | default("no nickname") %>
math:            <%= count * 2 + 1 %> / <%= (count / 4) | round(2) %> / <%= count // 4 %> / <%= count % 4 %>
concat (~):      <%= name ~ "-" ~ count %>
<% set greeting = "Hello, " ~ (name | title) ~ "!" %>
set:             <%= greeting %>
<% if count > 10 %>
if:              count is big (<%= count %>)
<% elif count > 5 %>
if:              count is medium (<%= count %>)
<% else %>
if:              count is small (<%= count %>)
<% endif %>
inline if:       <%= "admin" if user.admin else "regular user" %>
<% if nickname is defined %>
test:            nickname is defined
<% else %>
test:            nickname is not defined
<% endif %>
<% if "css" in tags %>
in:              "css" is in tags
<% endif %>
<% if name is string and count is number %>
types:           name is a string, count is a number
<% endif %>
whitespace:      [    <%=- name -%>    ]
